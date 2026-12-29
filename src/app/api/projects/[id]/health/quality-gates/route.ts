import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { requireProjectAccess } from "@/lib/authz";
import { workspacePlan } from "@/lib/billing/entitlements";
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const access = await requireProjectAccess(id, "health:read");
  if (!access.ok) return access.response;
  return NextResponse.json({ gates: await prisma.qualityGate.findMany({ where: { projectId: id }, include: { evaluations: { orderBy: { createdAt: "desc" }, take: 5 } } }) });
}
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const access = await requireProjectAccess(id, "project:manage");
  if (!access.ok) return access.response;
  const body = await req.json().catch(() => null);
  const parsed = z.object({ name: z.string().min(1).max(80), scope: z.enum(["overall","new_code"]).default("overall"),
    conditions: z.object({ maxCritical: z.number().int().min(0).optional(), maxHigh: z.number().int().min(0).optional(),
      minOverallScore: z.number().min(0).max(100).optional(), maxVulnerableDependencies: z.number().int().min(0).optional(),
      requireTests: z.boolean().optional() }) }).safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: { code: "VALIDATION", message: "Invalid quality gate." } }, { status: 400 });
  if (parsed.data.scope === "new_code") {
    const project = await prisma.project.findUnique({ where: { id }, select: { workspaceId: true } });
    if (project?.workspaceId && !(await workspacePlan(project.workspaceId)).limits.advancedQualityGates)
      return NextResponse.json({ error: { code: "ENTITLEMENT_LIMIT", message: "New-code quality gates need a paid plan. Overall gates stay free." } }, { status: 402 });
  }
  const gate = await prisma.qualityGate.create({ data: { projectId: id, name: parsed.data.name, scope: parsed.data.scope, conditionsJson: JSON.stringify(parsed.data.conditions) } });
  return NextResponse.json({ gate }, { status: 201 });
}

const GatePatch = z.object({ gateId: z.string().min(1), name: z.string().min(1).max(80).optional(),
  scope: z.enum(["overall", "new_code"]).optional(), enabled: z.boolean().optional(),
  conditions: z.object({ maxCritical: z.number().int().min(0).optional(), maxHigh: z.number().int().min(0).optional(),
    minOverallScore: z.number().min(0).max(100).optional(), maxVulnerableDependencies: z.number().int().min(0).optional(),
    requireTests: z.boolean().optional() }).optional() });
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const access = await requireProjectAccess(id, "project:manage");
  if (!access.ok) return access.response;
  const parsed = GatePatch.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: { code: "VALIDATION", message: "Invalid quality gate update." } }, { status: 400 });
  const gate = await prisma.qualityGate.findFirst({ where: { id: parsed.data.gateId, projectId: id } });
  if (!gate) return NextResponse.json({ error: { code: "NOT_FOUND", message: "Gate not found." } }, { status: 404 });
  const updated = await prisma.qualityGate.update({ where: { id: gate.id }, data: {
    ...(parsed.data.name ? { name: parsed.data.name } : {}),
    ...(parsed.data.scope ? { scope: parsed.data.scope } : {}),
    ...(parsed.data.enabled !== undefined ? { enabled: parsed.data.enabled } : {}),
    ...(parsed.data.conditions ? { conditionsJson: JSON.stringify(parsed.data.conditions) } : {}) } });
  return NextResponse.json({ gate: updated });
}
export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const access = await requireProjectAccess(id, "project:manage");
  if (!access.ok) return access.response;
  const parsed = z.object({ gateId: z.string().min(1) }).safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: { code: "VALIDATION", message: "gateId required." } }, { status: 400 });
  await prisma.qualityGate.deleteMany({ where: { id: parsed.data.gateId, projectId: id } });
  return NextResponse.json({ deleted: true });
}
