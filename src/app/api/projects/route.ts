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
    const projects = await prisma.project.findMany({
      where: { AND: [projectAccessWhere(user.id), ...(workspaceId ? [{ workspaceId }] : [])] },
      take,
      orderBy: [{ updatedAt: "desc" }],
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

    return NextResponse.json({
      projects: projects.map((p) => ({
        ...p,
        frameworks: safeJsonParse<string[]>(p.frameworksJson, []),
        languages: safeJsonParse<LanguageStat[]>(p.languagesJson, []),
      })),
    });
  } catch (err) {
    return errorToResponse(err);
  }
}
