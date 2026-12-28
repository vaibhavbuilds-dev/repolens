import { NextResponse } from "next/server";
import { createHash } from "node:crypto";
import { prisma } from "@/lib/db";
import { errorToResponse } from "@/lib/apiHelpers";
import { requireProjectAccess } from "@/lib/authz";
import { analyzePullRequestImpact } from "@/lib/prImpact/analyze";
import type { PRFileInput, PRFileStatus, PRDependencyInput } from "@/lib/prImpact/types";

export const runtime = "nodejs";
export const maxDuration = 60;

type GitHubPullRequest = {
  number: number;
  title: string;
  state: string;
  html_url?: string;
  user?: { login?: string } | null;
  created_at?: string;
  updated_at?: string;
  base: { ref: string; sha: string };
  head: { ref: string; sha: string };
  draft?: boolean;
};

type GitHubCompare = { merge_base_commit?: { sha?: string } };

type GitHubCompareFile = {
  filename: string;
  previous_filename?: string;
  status: string;
  additions: number;
  deletions: number;
  patch?: string;
};

function githubHeaders(): HeadersInit {
  const token = process.env.GITHUB_TOKEN?.trim();
  return {
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
    "User-Agent": "RepoLens-PR-Impact",
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
}

async function githubJson<T>(url: string): Promise<T> {
  const response = await fetch(url, {
    headers: githubHeaders(),
    signal: AbortSignal.timeout(15_000),
    cache: "no-store",
  });
  if (!response.ok) {
    const status = response.status === 404 ? 404 : response.status === 403 || response.status === 429 ? 429 : 502;
    throw Object.assign(new Error(
      response.status === 404
        ? "The pull request or one of its commits could not be found. Check that the repository is public and the PR number is correct."
        : response.status === 403 || response.status === 429
          ? "GitHub API rate limit or permission restriction. Configure GITHUB_TOKEN and retry."
          : `GitHub returned HTTP ${response.status} while reading pull request data.`
    ), { statusCode: status });
  }
  return response.json() as Promise<T>;
}

async function githubFile(owner: string, repo: string, path: string, sha: string): Promise<string | null> {
  const encodedPath = path.split("/").map(encodeURIComponent).join("/");
  const response = await fetch(
    `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${encodedPath}?ref=${encodeURIComponent(sha)}`,
    { headers: githubHeaders(), signal: AbortSignal.timeout(12_000), cache: "no-store" }
  );
  if (response.status === 404) return null;
  if (response.status === 403 || response.status === 429) {
    throw Object.assign(new Error("GitHub API rate limit or permission restriction while reading a file. Configure GITHUB_TOKEN and retry."), { statusCode: 429 });
  }
  if (!response.ok) {
    throw Object.assign(new Error(`GitHub returned HTTP ${response.status} while reading file content.`), { statusCode: 502 });
  }
  const payload = await response.json() as { content?: string; encoding?: string; size?: number };
  if (payload.encoding !== "base64" || !payload.content || (payload.size ?? 0) > 100_000) return null;
  return Buffer.from(payload.content.replace(/\n/g, ""), "base64").toString("utf8");
}

function safeStatus(status: string): PRFileStatus {
  if (status === "added" || status === "removed" || status === "renamed") return status;
  return "modified";
}

function stableRevisionKey(baseSha: string, headSha: string): string {
  return createHash("sha256").update(`${baseSha}...${headSha}`).digest("hex");
}

async function mapWithConcurrency<T, R>(items: T[], concurrency: number, mapper: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let nextIndex = 0;
  async function worker() {
    while (true) {
      const index = nextIndex++;
      if (index >= items.length) return;
      results[index] = await mapper(items[index], index);
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, () => worker()));
  return results;
}

export async function POST(
  _req: Request,
  context: { params: Promise<{ id: string; number: string }> }
) {
  try {
    const { id, number: rawNumber } = await context.params;
    const access = await requireProjectAccess(id);
    if (!access.ok) return access.response;

    const number = Number(rawNumber);
    if (!Number.isSafeInteger(number) || number <= 0) {
      return NextResponse.json({ error: { code: "INVALID_PR_NUMBER", message: "A valid positive pull request number is required." } }, { status: 400 });
    }

    const project = await prisma.project.findUnique({
      where: { id },
      select: { owner: true, repoName: true, repoUrl: true, name: true },
    });
    if (!project?.owner || !project.repoName) {
      return NextResponse.json({ error: { code: "GITHUB_REPOSITORY_REQUIRED", message: "This project is not linked to a GitHub repository." } }, { status: 400 });
    }

    const apiBase = `https://api.github.com/repos/${encodeURIComponent(project.owner)}/${encodeURIComponent(project.repoName)}`;
    const pr = await githubJson<GitHubPullRequest>(`${apiBase}/pulls/${number}`);
    // Correct comparison point: snapshots must come from the merge-base, not the
    // current base tip, otherwise unrelated base-branch changes pollute the diff.
    let mergeBaseSha = pr.base.sha;
    try {
      const compare = await githubJson<GitHubCompare>(
        `${apiBase}/compare/${encodeURIComponent(pr.base.sha)}...${encodeURIComponent(pr.head.sha)}`
      );
      if (compare.merge_base_commit?.sha) mergeBaseSha = compare.merge_base_commit.sha;
    } catch {
      // Fall back to base tip; the limitation is disclosed in the report below.
    }
    const changed: GitHubCompareFile[] = [];
    for (let page = 1; page <= 4; page++) {
      const batch = await githubJson<GitHubCompareFile[]>(
        `${apiBase}/pulls/${number}/files?per_page=100&page=${page}`
      );
      changed.push(...batch);
      if (changed.length > 300) {
        return NextResponse.json({ error: { code: "PR_TOO_LARGE", message: "This PR changes more than 300 files. Split it into smaller pull requests for a complete review." } }, { status: 413 });
      }
      if (batch.length < 100) break;
    }

    const indexedDependencies = await prisma.dependency.findMany({
      where: { projectId: id },
      select: { sourcePath: true, targetPath: true, kind: true, evidence: true, line: true, confidence: true, symbolNamesJson: true },
    });
    const dependencies: PRDependencyInput[] = indexedDependencies.map((edge) => ({
      sourcePath: edge.sourcePath,
      targetPath: edge.targetPath,
      kind: edge.kind,
      evidence: edge.evidence,
      line: edge.line,
      confidence: edge.confidence,
      symbolNames: (() => { try { return JSON.parse(edge.symbolNamesJson) as string[]; } catch { return []; } })(),
    }));

    const astCandidates = changed.filter((file) => /\.(ts|tsx|js|jsx|mts|cts|mjs|cjs)$/i.test(file.filename));
    const snapshotPaths = new Set(astCandidates.slice(0, 40).map((file) => file.filename));
    const fileInputs: PRFileInput[] = await mapWithConcurrency(changed, 3, async (file) => {
      const status = safeStatus(file.status);
      const basePath = file.previous_filename ?? file.filename;
      const shouldFetchSnapshots = snapshotPaths.has(file.filename);
      const [baseContent, headContent] = shouldFetchSnapshots ? await Promise.all([
        status === "added" ? Promise.resolve(null) : githubFile(project.owner!, project.repoName!, basePath, mergeBaseSha),
        status === "removed" ? Promise.resolve(null) : githubFile(project.owner!, project.repoName!, file.filename, pr.head.sha),
      ]) : [null, null];
      return {
        path: file.filename,
        previousPath: file.previous_filename ?? null,
        status,
        additions: file.additions ?? 0,
        deletions: file.deletions ?? 0,
        patch: file.patch ?? null,
        baseContent,
        headContent,
      };
    });

    const analysis = analyzePullRequestImpact(fileInputs, dependencies);
    if (changed.some((file) => !file.patch)) {
      analysis.limitations.push("GitHub omitted one or more file patches (for example, binary or very large files); those changes are represented by file metadata and available snapshots only.");
    }
    if (astCandidates.length > 40) {
      analysis.limitations.push("AST snapshots were limited to the first 40 changed TypeScript/JavaScript files to bound GitHub API usage and memory.");
    }

    if (mergeBaseSha === pr.base.sha) {
      analysis.limitations.push("Merge-base could not be confirmed separately; base snapshots use the base branch tip.");
    }
    const revisionKey = stableRevisionKey(mergeBaseSha, pr.head.sha);
    const record = await prisma.pullRequestRecord.upsert({
      where: { projectId_number: { projectId: id, number } },
      create: {
        projectId: id, number, title: pr.title, state: pr.state,
        baseRef: pr.base.ref, headRef: pr.head.ref,
      },
      update: {
        title: pr.title, state: pr.state, baseRef: pr.base.ref, headRef: pr.head.ref,
      },
    });

    const existingRevision = await prisma.pullRequestRevision.findUnique({
      where: { pullRequestId_revisionKey: { pullRequestId: record.id, revisionKey } },
      include: { analysis: true, files: true, findings: { orderBy: [{ riskScore: "desc" }, { createdAt: "asc" }] } },
    });
    if (existingRevision?.status === "completed" && existingRevision.analysis) {
      let graph: { limitations?: string[]; graph?: unknown; executionPaths?: unknown; riskFactors?: unknown; explanation?: string } = {};
      try { graph = JSON.parse(existingRevision.analysis.graphJson); } catch { graph = {}; }
      return NextResponse.json({
        pullRequest: { number: pr.number, title: pr.title, state: pr.state, draft: Boolean(pr.draft), author: pr.user?.login ?? null, htmlUrl: pr.html_url ?? null, createdAt: pr.created_at ?? null, updatedAt: pr.updated_at ?? null, base: pr.base, head: pr.head },
        revision: { id: existingRevision.id, baseSha: existingRevision.baseSha, mergeBaseSha: existingRevision.mergeBaseSha, headSha: existingRevision.headSha, revisionKey },
        analysis: {
          summary: JSON.parse(existingRevision.analysis.summaryJson),
          fileChanges: existingRevision.files.map((file) => ({
            path: file.path, previousPath: file.previousPath, status: file.status,
            additions: file.additions, deletions: file.deletions,
            patch: file.patch, symbolChanges: JSON.parse(file.symbolChangesJson),
          })),
          paths: JSON.parse(existingRevision.analysis.pathsJson),
          tests: JSON.parse(existingRevision.analysis.testsJson),
          findings: existingRevision.findings.map((finding) => ({
            id: finding.id, findingKey: finding.findingKey, severity: finding.severity,
            riskScore: finding.riskScore, confidence: finding.confidence, status: finding.status,
            title: finding.title, summary: finding.summary, filePath: finding.filePath,
            symbolName: finding.symbolName, startLine: finding.startLine, endLine: finding.endLine,
            evidence: JSON.parse(finding.evidenceJson),
          })),
          graph: graph.graph ?? { nodes: [], edges: [] },
          executionPaths: graph.executionPaths ?? [],
          riskFactors: graph.riskFactors ?? [],
          explanation: graph.explanation ?? "Stored analysis predates the deterministic explanation; re-analyse to refresh.",
          limitations: graph.limitations ?? [],
        },
      });
    }

    const revision = await prisma.pullRequestRevision.upsert({
      where: { pullRequestId_revisionKey: { pullRequestId: record.id, revisionKey } },
      create: {
        pullRequestId: record.id, revisionKey,
        baseSha: pr.base.sha, mergeBaseSha, headSha: pr.head.sha, status: "completed",
        completedAt: new Date(),
      },
      update: { status: "completed", mergeBaseSha, completedAt: new Date() },
    });

    await prisma.$transaction(async (tx) => {
      await tx.pullRequestChangedFile.deleteMany({ where: { revisionId: revision.id } });
      await tx.pullRequestImpactFinding.deleteMany({ where: { revisionId: revision.id } });
      await tx.pullRequestImpactAnalysis.deleteMany({ where: { revisionId: revision.id } });
    });

    await prisma.$transaction(async (tx) => {
      await tx.pullRequestChangedFile.createMany({
        data: analysis.fileChanges.map((file) => ({
          revisionId: revision.id, path: file.path, previousPath: file.previousPath ?? null,
          status: file.status, additions: file.additions, deletions: file.deletions,
          patch: file.patch ?? null,
          // Source snapshots are analyzed in memory but never retained in the database.
          baseContent: null,
          headContent: null,
          symbolChangesJson: JSON.stringify(file.symbolChanges),
        })),
      });
      await tx.pullRequestImpactFinding.deleteMany({ where: { revisionId: revision.id } });
      await tx.pullRequestImpactFinding.createMany({
        data: analysis.findings.map((finding) => ({
          revisionId: revision.id, findingKey: finding.findingKey,
          severity: finding.severity, riskScore: finding.riskScore,
          confidence: finding.confidence, title: finding.title,
          summary: finding.summary, filePath: finding.filePath,
          symbolName: finding.symbolName, startLine: finding.startLine,
          endLine: finding.endLine, evidenceJson: JSON.stringify(finding.evidence),
        })),
      });
      await tx.pullRequestImpactAnalysis.upsert({
        where: { revisionId: revision.id },
        create: {
          revisionId: revision.id, summaryJson: JSON.stringify(analysis.summary),
          graphJson: JSON.stringify({ paths: analysis.paths, graph: analysis.graph, executionPaths: analysis.executionPaths, riskFactors: analysis.riskFactors, explanation: analysis.explanation, limitations: analysis.limitations }), pathsJson: JSON.stringify(analysis.paths),
          testsJson: JSON.stringify(analysis.tests), completedAt: new Date(),
        },
        update: {
          summaryJson: JSON.stringify(analysis.summary),
          graphJson: JSON.stringify({ paths: analysis.paths, graph: analysis.graph, executionPaths: analysis.executionPaths, riskFactors: analysis.riskFactors, explanation: analysis.explanation, limitations: analysis.limitations }),
          pathsJson: JSON.stringify(analysis.paths), testsJson: JSON.stringify(analysis.tests),
          completedAt: new Date(),
        },
      });
    });

    const persistedFindings = await prisma.pullRequestImpactFinding.findMany({
      where: { revisionId: revision.id },
      orderBy: [{ riskScore: "desc" }, { createdAt: "asc" }],
    });
    return NextResponse.json({
      pullRequest: { number: pr.number, title: pr.title, state: pr.state, draft: Boolean(pr.draft), author: pr.user?.login ?? null, htmlUrl: pr.html_url ?? null, createdAt: pr.created_at ?? null, updatedAt: pr.updated_at ?? null, base: pr.base, head: pr.head },
      revision: { id: revision.id, baseSha: revision.baseSha, mergeBaseSha, headSha: revision.headSha, revisionKey },
      analysis: {
        ...analysis,
        findings: persistedFindings.map((finding) => ({
          id: finding.id, findingKey: finding.findingKey, severity: finding.severity,
          riskScore: finding.riskScore, confidence: finding.confidence, status: finding.status,
          title: finding.title, summary: finding.summary, filePath: finding.filePath,
          symbolName: finding.symbolName, startLine: finding.startLine, endLine: finding.endLine,
          evidence: JSON.parse(finding.evidenceJson),
          category: analysis.findings.find((f) => f.findingKey === finding.findingKey)?.category ?? "symbol_change",
          suggestedInvestigation: analysis.findings.find((f) => f.findingKey === finding.findingKey)?.suggestedInvestigation ?? "",
        })),
      },
    });
  } catch (err) {
    const statusCode = typeof err === "object" && err !== null && "statusCode" in err
      ? Number((err as { statusCode: number }).statusCode) : 500;
    if (statusCode >= 400 && statusCode < 600) {
      return NextResponse.json({ error: { code: statusCode === 404 ? "GITHUB_PR_NOT_FOUND" : statusCode === 429 ? "GITHUB_RATE_LIMIT" : "GITHUB_REQUEST_FAILED", message: err instanceof Error ? err.message : "GitHub request failed." } }, { status: statusCode });
    }
    return errorToResponse(err);
  }
}


export async function GET(
  _req: Request,
  context: { params: Promise<{ id: string; number: string }> }
) {
  try {
    const { id, number: rawNumber } = await context.params;
    const access = await requireProjectAccess(id);
    if (!access.ok) return access.response;
    const number = Number(rawNumber);
    if (!Number.isSafeInteger(number) || number <= 0) {
      return NextResponse.json({ error: { code: "INVALID_PR_NUMBER", message: "A valid positive pull request number is required." } }, { status: 400 });
    }
    const record = await prisma.pullRequestRecord.findUnique({
      where: { projectId_number: { projectId: id, number } },
      include: {
        revisions: {
          orderBy: { createdAt: "desc" },
          include: { analysis: true, findings: { orderBy: [{ riskScore: "desc" }, { createdAt: "asc" }] }, files: true },
        },
      },
    });
    if (!record) return NextResponse.json({ pullRequest: null, revisions: [] });
    return NextResponse.json({
      pullRequest: { number: record.number, title: record.title, state: record.state, baseRef: record.baseRef, headRef: record.headRef },
      revisions: record.revisions.map((revision) => ({
        id: revision.id, baseSha: revision.baseSha, mergeBaseSha: revision.mergeBaseSha, headSha: revision.headSha,
        status: revision.status, createdAt: revision.createdAt,
        summary: JSON.parse(revision.analysis?.summaryJson ?? "{}"),
        graph: (() => { try { return JSON.parse(revision.analysis?.graphJson ?? "{}"); } catch { return {}; } })(),
        paths: JSON.parse(revision.analysis?.pathsJson ?? "[]"),
        tests: JSON.parse(revision.analysis?.testsJson ?? "[]"),
        files: revision.files.map((file) => ({
          path: file.path, previousPath: file.previousPath, status: file.status,
          additions: file.additions, deletions: file.deletions,
          symbolChanges: JSON.parse(file.symbolChangesJson),
        })),
        findings: revision.findings.map((finding) => ({
          id: finding.id, findingKey: finding.findingKey, severity: finding.severity,
          riskScore: finding.riskScore, confidence: finding.confidence, status: finding.status,
          title: finding.title, summary: finding.summary, filePath: finding.filePath,
          symbolName: finding.symbolName, startLine: finding.startLine, endLine: finding.endLine,
          evidence: JSON.parse(finding.evidenceJson),
        })),
      })),
    });
  } catch (err) {
    return errorToResponse(err);
  }
}
