import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { errorToResponse } from "@/lib/apiHelpers";
import { safeJsonParse } from "@/lib/utils";
import { authenticationRequiredResponse, getAuthenticatedUser, projectAccessWhere } from "@/lib/authz";
import { ensurePersonalWorkspace } from "@/lib/workspace/service";
import type { LanguageStat } from "@/lib/types";

export async function GET(req: Request) {
  try {
    const user = await getAuthenticatedUser();
    if (!user) return authenticationRequiredResponse();

    await ensurePersonalWorkspace(user.id).catch(() => null); // backfill workspaceId
    const params = new URL(req.url).searchParams;
    const workspaceId = params.get("workspaceId");
    const take = Math.min(100, Math.max(1, Number(params.get("take") ?? 50) || 50));
    const cursor = params.get("cursor");
    const projects = await prisma.project.findMany({
      where: { AND: [projectAccessWhere(user.id), ...(workspaceId ? [{ workspaceId }] : [])] },
      take: take + 1,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
      select: {
        id: true,
        slug: true,
        name: true,
        sourceType: true,
        repoUrl: true,
        owner: true,
        repoName: true,
        defaultBranch: true,
        commitHash: true,
        primaryLanguage: true,
        description: true,
        totalFiles: true,
        totalFolders: true,
        totalLines: true,
        excludedCount: true,
        analysisStatus: true,
        errorMessage: true,
        frameworksJson: true,
        languagesJson: true,
        createdAt: true,
        lastAnalyzedAt: true,
        workspaceId: true,
        userId: true,
      },
    });

    const hasMore = projects.length > take;
    const page = hasMore ? projects.slice(0, take) : projects;
    return NextResponse.json({
      nextCursor: hasMore ? page[page.length - 1].id : null,
      projects: page.map((p) => ({
        ...p,
        frameworks: safeJsonParse<string[]>(p.frameworksJson, []),
        languages: safeJsonParse<LanguageStat[]>(p.languagesJson, []),
      })),
    });
  } catch (err) {
    return errorToResponse(err);
  }
}
