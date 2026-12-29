import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { requireProjectAccess } from "@/lib/authz";
const STATUSES = ["open", "accepted", "dismissed", "fixed", "resolved", "reopened"] as const;
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string; findingId: string }> }) {
  const { id, findingId } = await params;
  const access = await requireProjectAccess(id, "analysis:run");
  if (!access.ok) return access.response;
  const parsed = z.object({ status: z.enum(STATUSES), note: z.string().max(1000).optional() }).safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: { code: "VALIDATION", message: "Invalid finding status." } }, { status: 400 });
  const finding = await prisma.healthFinding.findFirst({ where: { id: findingId, scan: { projectId: id } } });
  if (!finding) return NextResponse.json({ error: { code: "NOT_FOUND", message: "Finding not found." } }, { status: 404 });
  const updated = await prisma.healthFinding.update({ where: { id: findingId }, data: {
    status: parsed.data.status, reviewedById: access.user.id, reviewedAt: new Date(),
    reviewNote: parsed.data.note ?? finding.reviewNote,
    resolvedAt: ["fixed", "resolved"].includes(parsed.data.status) ? new Date() : null } });
  return NextResponse.json({ finding: updated });
}
