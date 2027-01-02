import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { RETENTION_DAYS, retentionCutoff } from "@/lib/retention";

/** Retention purge. Bearer CRON_SECRET required. Deletes only operational
 *  records past their window; projects/account data stay until owner deletes. */
export async function POST(req: NextRequest) {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret) return NextResponse.json({ error: "Cron not configured" }, { status: 503 });
  if (req.headers.get("authorization") !== `Bearer ${secret}`)
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const now = new Date();
  const [webhooks, invitations, runs, audits] = await Promise.all([
    prisma.billingEvent.deleteMany({ where: { eventType: { startsWith: "github." }, processedAt: { lt: retentionCutoff(RETENTION_DAYS.webhookEvents, now) } } }),
    prisma.workspaceInvitation.deleteMany({ where: { status: { in: ["expired", "revoked", "rejected"] }, updatedAt: { lt: retentionCutoff(RETENTION_DAYS.expiredInvitations, now) } } }),
    prisma.analysisRun.deleteMany({ where: { startedAt: { lt: retentionCutoff(RETENTION_DAYS.analysisRuns, now) }, status: { in: ["completed", "failed"] } } }),
    prisma.workspaceAuditEvent.deleteMany({ where: { createdAt: { lt: retentionCutoff(RETENTION_DAYS.auditEvents, now) } } }),
  ]);
  return NextResponse.json({ ok: true, deleted: {
    webhookEvents: webhooks.count, invitations: invitations.count,
    analysisRuns: runs.count, auditEvents: audits.count } });
}
