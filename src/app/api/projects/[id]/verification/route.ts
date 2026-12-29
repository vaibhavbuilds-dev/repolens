import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { requireProjectAccess } from "@/lib/authz";
import { verifyChange } from "@/lib/verification/engine";
import { fetchRevisionSnapshots } from "@/lib/verification/snapshots";
import { fetchCiChecks } from "@/lib/verification/ci";
import { runAiReview } from "@/lib/verification/aiReview";
import { rankMemories } from "@/lib/engineeringMemory/search";
import { checkRateLimit } from "@/lib/rateLimit";
import { reserveUsage, confirmUsage, releaseUsage, recordUsage } from "@/lib/billing/entitlements";
import { randomUUID } from "crypto";

export const runtime = "nodejs";
export const maxDuration = 120;

const BodySchema = z.object({
  pullRequestNumber: z.number().int().positive().max(10_000_000),
});

function errorResponse(code: string, message: string, status: number) {
  return NextResponse.json({ error: { code, message } }, { status });
}

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const startedAt = Date.now();
  try {
    const { id } = await context.params;
    const access = await requireProjectAccess(id, "analysis:run");
    if (!access.ok) return access.response;
    if (!checkRateLimit(`verification:${access.user.id}`, 10, 60_000)) {
      return errorResponse("RATE_LIMITED", "Too many verification runs. Wait a minute and retry.", 429);
    }
    const raw = await request.json().catch(() => null);
    const parsed = BodySchema.safeParse(raw);
    if (!parsed.success) return errorResponse("INVALID_PR_NUMBER", "Provide a valid pullRequestNumber.", 400);
    const pullRequestNumber = parsed.data.pullRequestNumber;

    const project = await prisma.project.findUnique({
      where: { id }, select: { owner: true, repoName: true, workspaceId: true },
    });
    if (!project?.owner || !project.repoName) {
      return errorResponse("GITHUB_REPOSITORY_REQUIRED", "This project is not linked to a GitHub repository.", 400);
    }

    const pr = await prisma.pullRequestRecord.findFirst({
      where: { projectId: id, number: pullRequestNumber },
      include: { revisions: { orderBy: { createdAt: "desc" }, take: 1, include: { files: true, analysis: true } } },
    });
    const revision = pr?.revisions[0];
    if (!pr || !revision || revision.status !== "completed" || !revision.analysis) {
      return errorResponse("PR_ANALYSIS_REQUIRED", "Run PR Impact Intelligence for this pull request first. Verification uses its pinned revision.", 409);
    }
    const mergeBaseSha = revision.mergeBaseSha ?? revision.baseSha;
    const usageKey = `usage:verification:${randomUUID()}`;
    if (project.workspaceId) {
      const ent = await reserveUsage({ workspaceId: project.workspaceId, userId: access.user.id, projectId: id, kind: "verification", idempotencyKey: usageKey });
      if (!ent.allowed) return errorResponse("ENTITLEMENT_LIMIT", ent.reason, 402);
    }
    try {

    // P0 fix: source is re-fetched from GitHub at the exact pinned SHAs.
    // Stored baseContent/headContent are deliberately null (privacy), and a
    // review must never run on empty source while claiming success.
    const snapshots = await fetchRevisionSnapshots({
      owner: project.owner, repo: project.repoName,
      files: revision.files.map((f) => ({ path: f.path, previousPath: f.previousPath, status: f.status })),
      mergeBaseSha, headSha: revision.headSha,
    });
    const ci = await fetchCiChecks({ owner: project.owner, repo: project.repoName, headSha: revision.headSha });

    let tests: unknown[] = [];
    try { tests = JSON.parse(revision.analysis.testsJson) as unknown[]; } catch { tests = []; }

    const memories = await prisma.engineeringMemory.findMany({
      where: { projectId: id, status: "accepted", deletedAt: null },
      orderBy: { updatedAt: "desc" }, take: 300,
    });
    const relevant = rankMemories(
      memories, [pr.title, ...revision.files.map((f) => f.path)].join(" "), 12,
      { filePaths: revision.files.map((f) => f.path), acceptedOnly: true }
    );

    const preliminary = verifyChange({
      snapshots,
      changedFiles: revision.files.map((f) => ({ path: f.path, status: f.status, previousPath: f.previousPath })),
      tests, memories: relevant,
      baseSha: revision.baseSha, mergeBaseSha, headSha: revision.headSha,
      ciChecks: ci.checks, ciStatus: ci.status, aiStatus: "unavailable",
    });

    const ai = await runAiReview({
      snapshots, deterministicFindings: preliminary.findings,
      memories: relevant.map((m) => ({ id: m.id, title: m.title, description: m.description })),
      headSha: revision.headSha,
      userId: access.user.id,
    });

    const result = ai.status === "unavailable" ? preliminary : verifyChange({
      snapshots,
      changedFiles: revision.files.map((f) => ({ path: f.path, status: f.status, previousPath: f.previousPath })),
      tests, memories: relevant,
      baseSha: revision.baseSha, mergeBaseSha, headSha: revision.headSha,
      ciChecks: ci.checks, ciStatus: ci.status, aiStatus: ai.status,
    });
    const allFindings = [...result.findings, ...ai.findings];

    const run = await prisma.verificationRun.create({
      data: {
        projectId: id, pullRequestId: pr.id, revisionId: revision.id,
        baseSha: revision.baseSha, mergeBaseSha, headSha: revision.headSha,
        status: result.status, readiness: result.readiness,
        score: result.score, coverage: result.coverage, summary: result.summary,
        checksJson: JSON.stringify(result.checks),
        metricsJson: JSON.stringify({ ...result.metrics, aiRejectedCitations: ai.status === "completed" ? ai.rejectedCitations : 0, ciReason: ci.reason ?? null }),
        verifierVersion: result.verifierVersion, ruleSetVersion: result.ruleSetVersion,
        aiStatus: ai.status, aiProvider: ai.provider, aiModel: ai.model,
        durationMs: Date.now() - startedAt,
        completedAt: new Date(),
        executionCompletedAt: ci.checks.length && ci.checks.every((c) => c.status === "completed") ? new Date() : null,
        findings: {
          create: allFindings.map((f) => ({
            ruleKey: f.ruleKey, origin: f.origin, category: f.category,
            severity: f.severity, confidence: f.confidence, status: f.status,
            title: f.title, explanation: f.explanation, filePath: f.filePath,
            symbolName: f.symbolName, startLine: f.startLine, endLine: f.endLine,
            sourceSha: f.sourceSha, snapshotHash: f.snapshotHash,
            evidenceJson: JSON.stringify(f.evidence),
            relatedMemoryIdsJson: JSON.stringify(f.relatedMemoryIds ?? []),
            recommendation: f.recommendation,
          })),
        },
        snapshots: {
          create: snapshots.map((s) => ({
            revisionId: revision.id, projectId: id, pullRequestNumber,
            path: s.path, previousPath: s.previousPath, kind: s.kind,
            commitSha: s.commitSha, blobSha: s.blobSha, contentHash: s.contentHash,
            byteCount: s.byteCount, language: s.language, status: s.status, reason: s.reason,
          })),
        },
        ciChecks: {
          create: ci.checks.map((c) => ({
            githubCheckId: c.githubCheckId, githubRunId: c.githubRunId, name: c.name,
            workflowName: c.workflowName, commitSha: c.commitSha, status: c.status,
            conclusion: c.conclusion,
            startedAt: c.startedAt ? new Date(c.startedAt) : null,
            completedAt: c.completedAt ? new Date(c.completedAt) : null,
            durationMs: c.durationMs, htmlUrl: c.htmlUrl,
          })),
        },
      },
      include: { findings: true, snapshots: true, ciChecks: true },
    });

    if (project.workspaceId) {
      await confirmUsage(usageKey);
      if (ai.status === "completed")
        await recordUsage({ workspaceId: project.workspaceId, userId: access.user.id, projectId: id, usageType: "ai_review", idempotencyKey: `usage:ai:${run.id}` });
    }
    return NextResponse.json({
      run: {
        ...run,
        checks: result.checks,
        metrics: JSON.parse(run.metricsJson),
        findings: run.findings.map((f) => ({ ...f, evidence: JSON.parse(f.evidenceJson) })),
        // Source content itself is never returned or stored; only metadata.
        snapshots: run.snapshots,
        ciChecks: run.ciChecks,
        changedFiles: revision.files.map((f) => ({
          path: f.path, previousPath: f.previousPath, status: f.status,
          additions: f.additions, deletions: f.deletions, patch: f.patch,
        })),
        pullRequest: { number: pr.number, title: pr.title, baseRef: pr.baseRef, headRef: pr.headRef },
      },
      memoriesUsed: relevant.map((m) => ({
        id: m.id, title: m.title, category: m.category, relevance: m.relevance,
        retrievalExplanation: m.retrievalExplanation,
      })),
    }, { status: 201 });
    } catch (inner) {
      // Failed verification is never charged.
      const proj = await prisma.project.findUnique({ where: { id }, select: { workspaceId: true } }).catch(() => null);
      if (proj?.workspaceId) await releaseUsage(usageKey).catch(() => null);
      throw inner;
    }
  } catch (error) {
    console.error("Verification failed", error instanceof Error ? error.message : "unknown");
    return errorResponse("VERIFICATION_FAILED", "Unable to verify this PR. Confirm PR Impact analysis completed and retry.", 500);
  }
}

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const access = await requireProjectAccess(id);
  if (!access.ok) return access.response;
  const url = new URL(request.url);
  const take = Math.max(1, Math.min(Number(url.searchParams.get("limit") ?? 20) || 20, 50));
  const runs = await prisma.verificationRun.findMany({
    where: { projectId: id }, orderBy: { createdAt: "desc" }, take,
    include: {
      findings: { orderBy: [{ createdAt: "asc" }] },
      snapshots: true, ciChecks: true,
      pullRequest: { select: { number: true, title: true, baseRef: true, headRef: true } },
    },
  });
  return NextResponse.json({
    runs: runs.map((run) => ({
      ...run,
      checks: JSON.parse(run.checksJson),
      metrics: JSON.parse(run.metricsJson || "{}"),
      findings: run.findings.map((f) => ({ ...f, evidence: JSON.parse(f.evidenceJson) })),
    })),
  });
}
