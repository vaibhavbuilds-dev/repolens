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
  const sp = new URL(req.url).searchParams;
  const take = Math.min(50, Math.max(1, Number(sp.get("take") ?? 20) || 20));
  const cursor = sp.get("cursor");
  const rows = await prisma.healthScan.findMany({ where: { projectId: id }, orderBy: [{ startedAt: "desc" }, { id: "desc" }], take: take + 1,
    ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    include: { metrics: true, findings: { orderBy: [{ severity: "asc" }], take: 300 }, dependencies: { take: 500 },
      gateEvaluations: { include: { gate: true } } } });
  const hasMore = rows.length > take;
  const scans = hasMore ? rows.slice(0, take) : rows;
  return NextResponse.json({ scans, nextCursor: hasMore ? scans[scans.length - 1].id : null });
}
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const access = await requireProjectAccess(id, "health:run");
  if (!access.ok) return access.response;
  if (!checkRateLimit(`health:${access.user.id}`, 10, 60_000)) return NextResponse.json({ error: { code: "RATE_LIMITED", message: "Too many scans. Wait a minute." } }, { status: 429 });
  const body = await req.json().catch(() => ({}));
  const parsed = z.object({ scanType: z.enum(["manual","post_index","incremental","scheduled"]).default("manual"), idempotencyKey: z.string().min(1).max(100).optional(), schedule: z.boolean().optional() }).safeParse(body ?? {});
  if (!parsed.success) return NextResponse.json({ error: { code: "VALIDATION", message: "Invalid scan request." } }, { status: 400 });
  try {
    if (parsed.data.schedule) {
      const job = await prisma.healthScanJob.upsert({
        where: { idempotencyKey: `job:${id}:${parsed.data.idempotencyKey ?? new Date().toISOString().slice(0, 10)}` },
        create: { projectId: id, requestedById: access.user.id, scanType: "scheduled",
          idempotencyKey: `job:${id}:${parsed.data.idempotencyKey ?? new Date().toISOString().slice(0, 10)}` },
        update: {} });
      return NextResponse.json({ job, note: "Scheduled. A worker (cron endpoint) processes durable jobs; it is not running yet." }, { status: 202 });
    }
    const scan = await runHealthScan(id, access.user.id, parsed.data.scanType, parsed.data.idempotencyKey);
    return NextResponse.json({ scan });
  } catch (err) {
    const code = (err as { code?: string }).code;
    return NextResponse.json({ error: { code: code ?? "SCAN_FAILED", message: err instanceof Error ? err.message : "Scan failed" } }, { status: code === "ENTITLEMENT_LIMIT" ? 402 : code === "SCAN_IN_PROGRESS" ? 409 : 500 });
  }
}
