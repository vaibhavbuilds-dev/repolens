import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { requireProjectAccess } from "@/lib/authz";
import { checkRateLimit } from "@/lib/rateLimit";

export const runtime = "nodejs";
export const maxDuration = 60;

const BodySchema = z.object({ limit: z.number().int().min(1).max(30).optional() });

/**
 * Historical extraction: scans recently merged PRs and creates PROPOSED
 * memory candidates with provenance. Nothing is auto-accepted. Extraction
 * here is deterministic (title/body heuristics); it does not claim AI
 * inference. Candidates already extracted (same sourceRef) are skipped,
 * which makes re-runs incremental/idempotent.
 */
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const access = await requireProjectAccess(id, "memory:contribute");
  if (!access.ok) return access.response;
  if (!checkRateLimit(`memory-extract:${access.user.id}`, 5, 60_000)) {
    return NextResponse.json({ error: { code: "RATE_LIMITED", message: "Too many extraction runs." } }, { status: 429 });
  }
  const parsed = BodySchema.safeParse(await request.json().catch(() => ({})));
  const limit = parsed.success ? parsed.data.limit ?? 15 : 15;

  const project = await prisma.project.findUnique({ where: { id }, select: { owner: true, repoName: true } });
  if (!project?.owner || !project.repoName) {
    return NextResponse.json({ error: { code: "GITHUB_REPOSITORY_REQUIRED", message: "This project is not linked to a GitHub repository." } }, { status: 400 });
  }
  const token = process.env.GITHUB_TOKEN?.trim();
  const response = await fetch(
    `https://api.github.com/repos/${encodeURIComponent(project.owner)}/${encodeURIComponent(project.repoName)}/pulls?state=closed&sort=updated&direction=desc&per_page=${limit}`,
    {
      headers: {
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "RepoLens-Memory-Extraction",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      signal: AbortSignal.timeout(15_000), cache: "no-store",
    }
  ).catch(() => null);
  if (!response || !response.ok) {
    return NextResponse.json(
      { error: { code: "GITHUB_UNAVAILABLE", message: "Could not read merged PR history from GitHub." } },
      { status: 502 }
    );
  }
  const pulls = (await response.json().catch(() => [])) as Array<{
    number: number; title: string; body?: string | null; html_url: string;
    merged_at?: string | null; merge_commit_sha?: string | null;
  }>;
  const merged = pulls.filter((p) => p.merged_at);

  let created = 0;
  let skipped = 0;
  for (const pr of merged) {
    const sourceRef = pr.html_url;
    const existing = await prisma.engineeringMemory.findFirst({
      where: { projectId: id, sourceRef }, select: { id: true },
    });
    if (existing) { skipped += 1; continue; }
    const body = (pr.body ?? "").trim().slice(0, 4000);
    const category = /fix|bug|regression/i.test(pr.title) ? "historical_bug"
      : /refactor|architecture|migrate/i.test(pr.title) ? "decision"
      : "implementation_note";
    await prisma.$transaction(async (tx) => {
      const memory = await tx.engineeringMemory.create({
        data: {
          projectId: id, category,
          title: `PR #${pr.number}: ${pr.title}`.slice(0, 180),
          description: body || `Merged pull request #${pr.number}. Review whether this records a lasting engineering decision.`,
          reasoning: "Extracted candidate from merged PR history. Explicit vs inferred is not asserted; a developer must review before acceptance.",
          status: "proposed", confidence: "inferred",
          sourceType: "historical_pr", sourceRef,
          evidenceJson: JSON.stringify([pr.html_url, pr.merge_commit_sha ? `merge commit ${pr.merge_commit_sha}` : "no merge commit reported"]),
          relatedPr: pr.number, revision: pr.merge_commit_sha ?? null,
          authorId: access.user.id,
        },
      });
      await tx.engineeringMemoryEvent.create({
        data: { memoryId: memory.id, projectId: id, actorId: access.user.id, eventType: "extracted_candidate",
          nextJson: JSON.stringify({ status: "proposed", sourceRef }) },
      });
    });
    created += 1;
  }
  return NextResponse.json({
    scanned: merged.length, created, skipped,
    note: "Candidates are proposed only. Review and accept them in Engineering Memory before they enter agent context.",
  });
}
