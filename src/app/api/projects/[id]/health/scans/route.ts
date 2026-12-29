import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { requireProjectAccess } from "@/lib/authz";
import { runHealthScan } from "@/lib/health/scan";
import { checkRateLimit } from "@/lib/rateLimit";
export const maxDuration = 300;
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const access = await requireProjectAccess(id, "health:read");
  if (!access.ok) return access.response;
  const scans = await prisma.healthScan.findMany({ where: { projectId: id }, orderBy: { startedAt: "desc" }, take: 20,
    include: { metrics: true, findings: { orderBy: [{ severity: "asc" }], take: 300 }, dependencies: { take: 500 },
      gateEvaluations: { include: { gate: true } } } });
  return NextResponse.json({ scans });
}
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const access = await requireProjectAccess(id, "health:run");
  if (!access.ok) return access.response;
  if (!checkRateLimit(`health:${access.user.id}`, 10, 60_000)) return NextResponse.json({ error: { code: "RATE_LIMITED", message: "Too many scans. Wait a minute." } }, { status: 429 });
  const body = await req.json().catch(() => ({}));
  const parsed = z.object({ scanType: z.enum(["manual","post_index","incremental"]).default("manual") }).safeParse(body ?? {});
  if (!parsed.success) return NextResponse.json({ error: { code: "VALIDATION", message: "Invalid scan request." } }, { status: 400 });
  try {
    const scan = await runHealthScan(id, access.user.id, parsed.data.scanType);
    return NextResponse.json({ scan });
  } catch (err) {
    const code = (err as { code?: string }).code;
    return NextResponse.json({ error: { code: code ?? "SCAN_FAILED", message: err instanceof Error ? err.message : "Scan failed" } }, { status: code === "ENTITLEMENT_LIMIT" ? 402 : 500 });
  }
}
