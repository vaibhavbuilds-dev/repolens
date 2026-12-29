import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { errorToResponse } from "@/lib/apiHelpers";
import { safeJsonParse } from "@/lib/utils";
import type {
  DocIssue,
  EntryPointItem,
  ExcludedFileEntry,
  LanguageStat,
  PackageDependency,
  SetupGuideData,
} from "@/lib/types";
import { requireProjectAccess } from "@/lib/authz";
import { requireWorkspacePermission, auditData } from "@/lib/workspace/service";
import { z } from "zod";

export async function GET(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const access = await requireProjectAccess(id);
    if (!access.ok) return access.response;
    const project = await prisma.project.findUnique({
      where: { id },
      include: {
        analysisRuns: {
          orderBy: { startedAt: "desc" },
          take: 1,
        },
        _count: {
          select: {
            files: true,
            symbols: true,
            dependencies: true,
            flows: true,
            conversations: true,
          },
        },
      },
    });

    if (!project) {
      return NextResponse.json(
        {
          error: {
            code: "PROJECT_NOT_FOUND",
            message: "This project could not be found.",
            reason: "It may have been deleted or the URL is invalid.",
            recoveryAction: "Return to the RepoLens home page and select or import a repository.",
            retryable: false,
          },
        },
        { status: 404 }
      );
    }

    return NextResponse.json({
      project: {
        id: project.id,
        slug: project.slug,
        name: project.name,
        sourceType: project.sourceType,
        repoUrl: project.repoUrl,
        owner: project.owner,
        repoName: project.repoName,
        defaultBranch: project.defaultBranch,
        commitHash: project.commitHash,
        primaryLanguage: project.primaryLanguage,
        description: project.description,
        summary: project.summary,
        architectureSummary: project.architectureSummary,
        totalFiles: project.totalFiles,
        totalFolders: project.totalFolders,
        totalLines: project.totalLines,
        excludedCount: project.excludedCount,
        analysisStatus: project.analysisStatus,
        errorMessage: project.errorMessage,
        errorCode: project.errorCode,
        frameworks: safeJsonParse<string[]>(project.frameworksJson, []),
        languages: safeJsonParse<LanguageStat[]>(project.languagesJson, []),
        entryPoints: safeJsonParse<EntryPointItem[]>(project.entryPointsJson, []),
        dependencies: safeJsonParse<PackageDependency[]>(project.dependenciesJson, []),
        configFiles: safeJsonParse<string[]>(project.configFilesJson, []),
        testDirs: safeJsonParse<string[]>(project.testDirsJson, []),
        docFiles: safeJsonParse<string[]>(project.docFilesJson, []),
        excludedFiles: safeJsonParse<ExcludedFileEntry[]>(project.excludedFilesJson, []),
        setupGuide: safeJsonParse<SetupGuideData | null>(project.setupGuideJson, null),
        docIssues: safeJsonParse<DocIssue[]>(project.docIssuesJson, []),
        metadata: safeJsonParse<Record<string, unknown>>(project.metadataJson, {}),
        createdAt: project.createdAt,
        lastAnalyzedAt: project.lastAnalyzedAt,
        counts: project._count,
        latestRun: project.analysisRuns[0] ?? null,
      },
    });
  } catch (err) {
    return errorToResponse(err);
  }
}

export async function DELETE(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const access = await requireProjectAccess(id, "project:manage");
    if (!access.ok) return access.response;
    const existing = await prisma.project.findUnique({ where: { id } });
    if (!existing) {
      return NextResponse.json(
        {
          error: {
            code: "PROJECT_NOT_FOUND",
            message: "Project not found or already deleted.",
            recoveryAction: "Refresh your project list.",
            retryable: false,
          },
        },
        { status: 404 }
      );
    }

    await prisma.$transaction(async (tx) => {
      if (existing.workspaceId) await tx.workspaceAuditEvent.create({ data: auditData(existing.workspaceId, access.user.id, "project.deleted", "project", id, { name: existing.name }) });
      await tx.project.delete({ where: { id } });
    });
    return NextResponse.json({ deleted: true, id });
  } catch (err) {
    return errorToResponse(err);
  }
}

/** Move project to another workspace: manage permission required on BOTH sides. */
export async function PATCH(req: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const access = await requireProjectAccess(id, "project:manage");
    if (!access.ok) return access.response;
    const parsed = z.object({ workspaceId: z.string().min(1).max(100) }).safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: { code: "VALIDATION", message: "workspaceId required." } }, { status: 400 });
    const project = await prisma.project.findUnique({ where: { id }, select: { workspaceId: true, name: true } });
    if (!project) return NextResponse.json({ error: { code: "PROJECT_NOT_FOUND", message: "Project not found." } }, { status: 404 });
    if (!(await requireWorkspacePermission(parsed.data.workspaceId, access.user.id, "project:create")))
      return NextResponse.json({ error: { code: "FORBIDDEN", message: "You cannot move projects into that workspace." } }, { status: 403 });
    const updated = await prisma.$transaction(async (tx) => {
      const u = await tx.project.update({ where: { id }, data: { workspaceId: parsed.data.workspaceId }, select: { id: true, workspaceId: true } });
      if (project.workspaceId) await tx.workspaceAuditEvent.create({ data: auditData(project.workspaceId, access.user.id, "project.moved_out", "project", id, { to: parsed.data.workspaceId }) });
      await tx.workspaceAuditEvent.create({ data: auditData(parsed.data.workspaceId, access.user.id, "project.moved_in", "project", id, { from: project.workspaceId }) });
      return u;
    });
    return NextResponse.json({ project: updated });
  } catch (err) { return errorToResponse(err); }
}
