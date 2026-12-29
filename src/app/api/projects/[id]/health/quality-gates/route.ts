import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { requireProjectAccess } from "@/lib/authz";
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
  const gate = await prisma.qualityGate.create({ data: { projectId: id, name: parsed.data.name, scope: parsed.data.scope, conditionsJson: JSON.stringify(parsed.data.conditions) } });
  return NextResponse.json({ gate }, { status: 201 });
}
