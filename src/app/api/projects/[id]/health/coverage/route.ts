import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { requireProjectAccess } from "@/lib/authz";
import { parseCoverageReport } from "@/lib/health/engine";
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const access = await requireProjectAccess(id, "health:read");
  if (!access.ok) return access.response;
  const reports = await prisma.coverageReport.findMany({ where: { projectId: id }, orderBy: { createdAt: "desc" }, take: 10 });
  return NextResponse.json({ reports });
}
/** Upload an externally generated coverage report (CI artifact). Repo code is
 *  never executed here. Revision must match the indexed project revision. */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const access = await requireProjectAccess(id, "health:run");
  if (!access.ok) return access.response;
  const parsed = z.object({ format: z.enum(["lcov", "cobertura", "jacoco", "istanbul"]).optional(),
    revisionSha: z.string().min(7).max(100), content: z.string().min(1).max(5_000_000) })
    .safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: { code: "VALIDATION", message: "Provide coverage content (max 5MB) and the exact revisionSha it was generated for." } }, { status: 400 });
  const project = await prisma.project.findUnique({ where: { id }, select: { commitHash: true } });
  if (!project?.commitHash)
    return NextResponse.json({ error: { code: "REVISION_UNPINNED", message: "This project has no pinned indexed revision, so coverage cannot be attached honestly. Re-index from GitHub first." } }, { status: 409 });
  if (parsed.data.revisionSha !== project.commitHash)
    return NextResponse.json({ error: { code: "REVISION_MISMATCH", message: `Report is for ${parsed.data.revisionSha.slice(0, 8)} but the indexed revision is ${project.commitHash.slice(0, 8)}. Re-index or upload the matching report.` } }, { status: 409 });
  let result;
  try { result = parseCoverageReport(parsed.data.content, parsed.data.format); }
  catch (err) { return NextResponse.json({ error: { code: "INVALID_REPORT", message: err instanceof Error ? err.message : "Invalid coverage report." } }, { status: 400 }); }
  const report = await prisma.coverageReport.create({ data: { projectId: id,
    revisionSha: parsed.data.revisionSha, format: result.format,
    lineCoverage: result.lineCoverage, branchCoverage: result.branchCoverage, functionCoverage: result.functionCoverage,
    linesCovered: result.linesCovered, linesTotal: result.linesTotal,
    filesJson: JSON.stringify(result.files.slice(0, 500)), uploadedById: access.user.id } });
  return NextResponse.json({ report }, { status: 201 });
}
