import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "crypto";
import { prisma } from "@/lib/db";
import { runHealthScan } from "@/lib/health/scan";
export const maxDuration = 300;
/** Durable scheduled-scan worker. Scheduler (Vercel Cron / external) calls with
 *  Authorization: Bearer CRON_SECRET. Jobs are claimed with a lease; expired
 *  leases are recovered; retries are bounded with backoff. One bounded batch
 *  per call — a full-repo scan never runs inside the scheduler request loop. */
export async function POST(req: NextRequest) {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret) return NextResponse.json({ error: "Scheduler not configured (CRON_SECRET)." }, { status: 503 });
  if (req.headers.get("authorization") !== `Bearer ${secret}`)
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const workerId = randomUUID();
  const now = new Date();
  const candidates = await prisma.healthScanJob.findMany({
    where: { OR: [
      { status: { in: ["pending", "retrying"] }, runAfter: { lte: now } },
      { status: "running", leaseExpiresAt: { lt: now } }, // expired lease recovery
    ] },
    orderBy: { runAfter: "asc" }, take: 3 });
  const results: { jobId: string; status: string }[] = [];
  for (const job of candidates) {
    const claimed = await prisma.healthScanJob.updateMany({
      where: { id: job.id, OR: [{ status: { in: ["pending", "retrying"] } }, { status: "running", leaseExpiresAt: { lt: now } }] },
      data: { status: "running", lockedBy: workerId, leaseExpiresAt: new Date(Date.now() + 10 * 60_000), attempts: { increment: 1 } } });
    if (claimed.count !== 1) continue; // another worker won
    try {
      const scan = await runHealthScan(job.projectId, job.requestedById ?? "system", "scheduled", `job:${job.id}`);
      if (scan.status !== "completed") throw new Error(`Scan did not complete (status ${scan.status}).`);
      const done = await prisma.healthScanJob.updateMany({ where: { id: job.id, lockedBy: workerId, status: "running" },
        data: { status: "succeeded", scanId: scan.id, leaseExpiresAt: null, lockedBy: null, lastError: null } });
      if (done.count !== 1) throw new Error("Job lease lost before completion was recorded.");
      results.push({ jobId: job.id, status: "succeeded" });
    } catch (err) {
      const attempts = job.attempts + 1;
      const exhausted = attempts >= job.maxAttempts;
      await prisma.healthScanJob.updateMany({ where: { id: job.id, lockedBy: workerId }, data: {
        status: exhausted ? "failed" : "retrying", leaseExpiresAt: null, lockedBy: null,
        runAfter: new Date(Date.now() + Math.min(3600_000, 60_000 * 2 ** attempts)),
        lastError: err instanceof Error ? err.message.slice(0, 500) : "Job failed" } });
      results.push({ jobId: job.id, status: exhausted ? "failed" : "retrying" });
    }
  }
  return NextResponse.json({ processed: results });
}
