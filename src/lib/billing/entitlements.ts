import { prisma } from "@/lib/db";
import { effectivePlanKey, getPlan, periodKey, type Plan } from "./plans";
export async function workspacePlan(workspaceId: string): Promise<Plan> {
  const sub = await prisma.subscription.findUnique({ where: { workspaceId } });
  return getPlan(effectivePlanKey(sub));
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
    const used = await prisma.workspaceMembership.count({ where: { workspaceId, status: "active" } });
    return { allowed: used < plan.limits.members, plan, used, limit: plan.limits.members,
      reason: used < plan.limits.members ? "" : `${plan.name} plan allows ${plan.limits.members} member(s). Upgrade to invite more.` };
  }
  const map = { health_scan: plan.limits.healthScansPerMonth, verification: plan.limits.verificationRunsPerMonth, ai_review: plan.limits.aiReviewsPerMonth } as const;
  const limit = map[kind]; const used = await usageThisPeriod(workspaceId, kind);
  return { allowed: used < limit, plan, used, limit,
    reason: used < limit ? "" : `${plan.name} plan limit reached (${used}/${limit} this month). Upgrade for more capacity.` };
}
