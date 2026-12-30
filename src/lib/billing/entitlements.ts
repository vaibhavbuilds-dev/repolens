import { prisma } from "@/lib/db";
import { effectivePlanKey, effectiveSeatLimit, getPlan, periodKey, repositoryEntitlementDecision, type Plan } from "./plans";
export { repositoryEntitlementDecision } from "./plans";
export async function workspacePlan(workspaceId: string): Promise<Plan> {
  const sub = await prisma.subscription.findUnique({ where: { workspaceId } });
  return getPlan(effectivePlanKey(sub));
}
export async function workspaceSeatLimit(workspaceId: string): Promise<{ plan: Plan; limit: number; used: number; pending: number }> {
  const [sub, used, pending] = await Promise.all([
    prisma.subscription.findUnique({ where: { workspaceId } }),
    prisma.workspaceMembership.count({ where: { workspaceId, status: "active" } }),
    prisma.workspaceInvitation.count({ where: { workspaceId, status: "pending", expiresAt: { gt: new Date() } } }),
  ]);
  const plan = getPlan(effectivePlanKey(sub));
  return { plan, limit: effectiveSeatLimit(plan, sub?.seatQuantity), used, pending };
}
export async function usageThisPeriod(workspaceId: string, usageType: string): Promise<number> {
  const agg = await prisma.usageEvent.aggregate({
    where: { workspaceId, usageType, periodKey: periodKey(), status: { in: ["reserved", "recorded"] } }, _sum: { quantity: true },
  });
  return agg._sum.quantity ?? 0;
}
export async function recordUsage(args: { workspaceId: string; userId?: string; projectId?: string; usageType: string; quantity?: number; idempotencyKey: string; relatedOperation?: string }) {
  // Append-only + idempotent: retries with the same key never double-count.
  return prisma.usageEvent.upsert({
    where: { idempotencyKey: args.idempotencyKey },
    create: { workspaceId: args.workspaceId, userId: args.userId, projectId: args.projectId, usageType: args.usageType,
      quantity: args.quantity ?? 1, idempotencyKey: args.idempotencyKey, relatedOperation: args.relatedOperation, periodKey: periodKey() },
    update: {},
  });
}
export type EntitlementCheck = { allowed: boolean; plan: Plan; used: number; limit: number; reason: string; ownerBypass?: boolean };

export async function checkEntitlement(workspaceId: string, kind: "health_scan" | "verification" | "ai_review" | "repository" | "member", actorUserId?: string): Promise<EntitlementCheck> {
  const plan = await workspacePlan(workspaceId);
  if (kind === "repository") {
    const [used, workspace, ownerMembership] = await Promise.all([
      prisma.project.count({ where: { workspaceId } }),
      actorUserId ? prisma.workspace.findUnique({ where: { id: workspaceId }, select: { ownerId: true } }) : null,
      actorUserId ? prisma.workspaceMembership.findFirst({
        where: { workspaceId, userId: actorUserId, role: "owner", status: "active" }, select: { id: true },
      }) : null,
    ]);
    const isWorkspaceOwner = Boolean(actorUserId && (workspace?.ownerId === actorUserId || ownerMembership));
    return { plan, ...repositoryEntitlementDecision(plan, used, isWorkspaceOwner) };
  }
  if (kind === "member") {
    const seats = await workspaceSeatLimit(workspaceId);
    const used = seats.used + seats.pending; // pending invitations reserve a seat
    return { allowed: used < seats.limit, plan, used, limit: seats.limit,
      reason: used < seats.limit ? "" : `${plan.name} plan allows ${seats.limit} seat(s) (${seats.used} active, ${seats.pending} pending). Upgrade or buy more seats to invite more.` };
  }
  const map = { health_scan: plan.limits.healthScansPerMonth, verification: plan.limits.verificationRunsPerMonth, ai_review: plan.limits.aiReviewsPerMonth } as const;
  const limit = map[kind]; const used = await usageThisPeriod(workspaceId, kind);
  return { allowed: used < limit, plan, used, limit,
    reason: used < limit ? "" : `${plan.name} plan limit reached (${used}/${limit} this month). Upgrade for more capacity.` };
}

/** Atomic quota reservation: check + insert in one serializable transaction
 *  so concurrent operations cannot both take the last unit. Confirm on
 *  success, release on failure — failed work is never charged, retries with
 *  the same idempotency key never double-charge. */
export async function reserveUsage(args: { workspaceId: string; userId?: string; projectId?: string;
  kind: "health_scan" | "verification" | "ai_review"; idempotencyKey: string }) {
  return prisma.$transaction(async (tx) => {
    const existing = await tx.usageEvent.findUnique({ where: { idempotencyKey: args.idempotencyKey } });
    if (existing && existing.status !== "released") return { allowed: true, event: existing, reason: "" };
    const sub = await tx.subscription.findUnique({ where: { workspaceId: args.workspaceId } });
    const plan = getPlan(effectivePlanKey(sub));
    const limit = { health_scan: plan.limits.healthScansPerMonth, verification: plan.limits.verificationRunsPerMonth,
      ai_review: plan.limits.aiReviewsPerMonth }[args.kind];
    const agg = await tx.usageEvent.aggregate({ where: { workspaceId: args.workspaceId, usageType: args.kind,
      periodKey: periodKey(), status: { in: ["reserved", "recorded"] } }, _sum: { quantity: true } });
    const used = agg._sum.quantity ?? 0;
    if (used >= limit) return { allowed: false, event: null,
      reason: `${plan.name} plan limit reached (${used}/${limit} this month). Upgrade for more capacity.` };
    const event = existing
      ? await tx.usageEvent.update({ where: { id: existing.id }, data: { status: "reserved", periodKey: periodKey() } })
      : await tx.usageEvent.create({ data: { workspaceId: args.workspaceId, userId: args.userId, projectId: args.projectId,
          usageType: args.kind, idempotencyKey: args.idempotencyKey, periodKey: periodKey(), status: "reserved" } });
    return { allowed: true, event, reason: "" };
  }, { isolationLevel: "Serializable" });
}
export async function confirmUsage(idempotencyKey: string) {
  await prisma.usageEvent.updateMany({ where: { idempotencyKey, status: "reserved" }, data: { status: "recorded" } });
}
export async function releaseUsage(idempotencyKey: string) {
  await prisma.usageEvent.updateMany({ where: { idempotencyKey, status: "reserved" }, data: { status: "released" } });
}
