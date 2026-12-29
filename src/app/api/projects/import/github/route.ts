import { NextResponse } from "next/server";
import { z } from "zod";
import crypto from "node:crypto";
import { prisma } from "@/lib/db";
import { validateGitHubUrl } from "@/lib/security";
import { fetchPublicGitHubRepo } from "@/lib/ingestion/githubFetcher";
import { runAnalysisPipeline } from "@/lib/analysis/pipeline";
import { errorToResponse } from "@/lib/apiHelpers";
import { slugify } from "@/lib/utils";
import { authenticationRequiredResponse, getAuthenticatedUser } from "@/lib/authz";
import { resolveImportWorkspace } from "@/lib/workspace/service";
import { checkEntitlement, recordUsage } from "@/lib/billing/entitlements";

export const maxDuration = 300;

const bodySchema = z.object({
  url: z.string().min(1),
  workspaceId: z.string().min(1).max(100).optional(),
});

export async function POST(req: Request) {
  try {
    const user = await getAuthenticatedUser();
    if (!user) return authenticationRequiredResponse();

    const raw = await req.json().catch(() => null);
    const parsed = bodySchema.safeParse(raw);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: {
            code: "INVALID_REQUEST",
            message: "Please provide a valid GitHub repository URL.",
            recoveryAction: "Enter a URL like https://github.com/owner/repository.",
            retryable: true,
          },
        },
        { status: 400 }
      );
    }

    const workspace = await resolveImportWorkspace(user.id, parsed.data.workspaceId);
    if (!workspace) return NextResponse.json({ error: { code: "FORBIDDEN", message: "You cannot create projects in that workspace." } }, { status: 403 });
    const ent = await checkEntitlement(workspace.id, "repository");
    if (!ent.allowed) return NextResponse.json({ error: { code: "ENTITLEMENT_LIMIT", message: ent.reason } }, { status: 402 });
    // 1. Validate URL immediately (SSRF-safe)
    const { owner, repo, normalizedUrl, branch } = validateGitHubUrl(parsed.data.url);

    // 2. Fetch repository contents synchronously first so errors (404, private, rate limit, network) return cleanly!
    const fetched = await fetchPublicGitHubRepo(parsed.data.url);

    // 3. Create project + analysis run record
    const uniqueSuffix = crypto.randomBytes(3).toString("hex");
    const project = await prisma.project.create({
      data: {
        slug: `${slugify(`${owner}-${repo}`)}-${uniqueSuffix}`,
        userId: user.id,
        workspaceId: workspace.id,
        name: `${owner}/${repo}`,
        sourceType: "GITHUB",
        repoUrl: normalizedUrl,
        owner,
        repoName: repo,
        defaultBranch: branch ?? fetched.defaultBranch,
        commitHash: fetched.commitHash,
        description: fetched.description,
        analysisStatus: "running",
      },
    });

    const run = await prisma.analysisRun.create({
      data: {
        projectId: project.id,
        revision: fetched.commitHash,
        status: "running",
        stage: "received",
        stageIndex: 1,
        totalStages: 8,
        progressMessage: `Fetched ${fetched.files.length} file(s) from ${owner}/${repo}.`,
      },
    });

    // 4. Execute analysis pipeline
    await runAnalysisPipeline({
      projectId: project.id,
      projectName: project.name,
      runId: run.id,
      revision: fetched.commitHash,
      repoDescription: fetched.description,
      rawFiles: fetched.files,
      preExcluded: fetched.excluded,
    });

    await recordUsage({ workspaceId: workspace.id, userId: user.id, projectId: project.id, usageType: "repository_import", idempotencyKey: `usage:import:${project.id}` }).catch(() => null);
    return NextResponse.json(
      { projectId: project.id, runId: run.id, status: "completed", workspaceId: workspace.id },
      { status: 201 }
    );
  } catch (err) {
    return errorToResponse(err);
  }
}
