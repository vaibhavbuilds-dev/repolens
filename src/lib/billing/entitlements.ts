import { prisma } from "@/lib/db";
import { effectivePlanKey, effectiveSeatLimit, getPlan, periodKey, type Plan } from "./plans";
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
    where: { workspaceId, usageType, periodKey: periodKey() }, _sum: { quantity: true },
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
export type EntitlementCheck = { allowed: boolean; plan: Plan; used: number; limit: number; reason: string };
export async function checkEntitlement(workspaceId: string, kind: "health_scan" | "verification" | "ai_review" | "repository" | "member"): Promise<EntitlementCheck> {
  const plan = await workspacePlan(workspaceId);
  if (kind === "repository") {
    const used = await prisma.project.count({ where: { workspaceId } });
    return { allowed: used < plan.limits.repositories, plan, used, limit: plan.limits.repositories,
      reason: used < plan.limits.repositories ? "" : `${plan.name} plan allows ${plan.limits.repositories} repositories. Upgrade to add more.` };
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
