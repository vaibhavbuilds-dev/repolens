import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { requireProjectAccess } from "@/lib/authz";

const BodySchema = z.object({
  status: z.enum(["open", "needs_review", "accepted", "dismissed", "fixed", "false_positive", "deferred"]),
});

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string; findingId: string }> }
) {
  const { id, findingId } = await context.params;
  const access = await requireProjectAccess(id, "analysis:run");
  if (!access.ok) return access.response;
  const parsed = BodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: { code: "INVALID_STATUS", message: "Provide a valid finding status." } }, { status: 400 });
  }
  // Project-scoped lookup: a finding from another project is indistinguishable from missing.
  const finding = await prisma.verificationFinding.findFirst({
    where: { id: findingId, run: { projectId: id } },
    select: { id: true },
  });
  if (!finding) {
    return NextResponse.json({ error: { code: "FINDING_NOT_FOUND", message: "Finding not found." } }, { status: 404 });
  }
  const updated = await prisma.verificationFinding.update({
    where: { id: finding.id },
    data: { status: parsed.data.status },
  });
  return NextResponse.json({ finding: { ...updated, evidence: JSON.parse(updated.evidenceJson) } });
}
