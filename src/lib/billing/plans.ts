export type PlanKey = "free" | "pro" | "team" | "enterprise";
export interface PlanLimits {
  repositories: number; healthScansPerMonth: number; verificationRunsPerMonth: number;
  aiReviewsPerMonth: number; members: number; memoryRecords: number; historyDays: number;
  advancedQualityGates: boolean; reportExport: boolean; teamWorkspace: boolean;
}
export interface Plan {
  key: PlanKey; name: string; perSeat: boolean; limits: PlanLimits;
  priceIds: { monthly: string | null; annual: string | null };
  /** Display price text is owner-configured; null means "not configured", never invented. */
  displayPrice: { monthly: string | null; annual: string | null };
}
function env(name: string): string | null { const v = process.env[name]?.trim(); return v ? v : null; }
export function getPlans(): Plan[] {
  return [
    { key: "free", name: "Free", perSeat: false,
      limits: { repositories: 3, healthScansPerMonth: 10, verificationRunsPerMonth: 20, aiReviewsPerMonth: 20, members: 1, memoryRecords: 50, historyDays: 30, advancedQualityGates: false, reportExport: false, teamWorkspace: false },
      priceIds: { monthly: null, annual: null }, displayPrice: { monthly: "Free", annual: "Free" } },
    { key: "pro", name: "Pro", perSeat: false,
      limits: { repositories: 25, healthScansPerMonth: 200, verificationRunsPerMonth: 500, aiReviewsPerMonth: 200, members: 1, memoryRecords: 2000, historyDays: 365, advancedQualityGates: true, reportExport: true, teamWorkspace: false },
      priceIds: { monthly: env("STRIPE_PRICE_PRO_MONTHLY"), annual: env("STRIPE_PRICE_PRO_ANNUAL") },
      displayPrice: { monthly: env("REPOLENS_PRICE_PRO_MONTHLY"), annual: env("REPOLENS_PRICE_PRO_ANNUAL") } },
    { key: "team", name: "Team", perSeat: true,
      limits: { repositories: 100, healthScansPerMonth: 1000, verificationRunsPerMonth: 2000, aiReviewsPerMonth: 1000, members: 50, memoryRecords: 10000, historyDays: 730, advancedQualityGates: true, reportExport: true, teamWorkspace: true },
      priceIds: { monthly: env("STRIPE_PRICE_TEAM_MONTHLY"), annual: env("STRIPE_PRICE_TEAM_ANNUAL") },
      displayPrice: { monthly: env("REPOLENS_PRICE_TEAM_MONTHLY"), annual: env("REPOLENS_PRICE_TEAM_ANNUAL") } },
    { key: "enterprise", name: "Enterprise", perSeat: true,
      limits: { repositories: 1000, healthScansPerMonth: 10000, verificationRunsPerMonth: 20000, aiReviewsPerMonth: 10000, members: 500, memoryRecords: 100000, historyDays: 3650, advancedQualityGates: true, reportExport: true, teamWorkspace: true },
      priceIds: { monthly: env("STRIPE_PRICE_ENTERPRISE_MONTHLY"), annual: env("STRIPE_PRICE_ENTERPRISE_ANNUAL") },
      displayPrice: { monthly: env("REPOLENS_PRICE_ENTERPRISE_MONTHLY"), annual: env("REPOLENS_PRICE_ENTERPRISE_ANNUAL") } },
  ];
}
export function getPlan(key: string): Plan { return getPlans().find((p) => p.key === key) ?? getPlans()[0]; }
export function stripeConfigured(): boolean { return Boolean(env("STRIPE_SECRET_KEY")); }
export function planPurchasable(plan: Plan, interval: "monthly" | "annual"): boolean {
  return stripeConfigured() && Boolean(plan.priceIds[interval]);
}
export const PAST_DUE_GRACE_DAYS = 7;
/** Effective seats = min(purchased quantity, plan max). Free/pro are single-seat. */
export function effectiveSeatLimit(plan: Plan, seatQuantity: number | null | undefined): number {
  if (!plan.perSeat) return plan.limits.members;
  const purchased = Math.max(1, Math.floor(seatQuantity ?? 1));
  return Math.min(purchased, plan.limits.members);
}
/** Entitlements only from verified subscription state. past_due keeps access
 *  only inside the explicit grace window after currentPeriodEnd. */
export function effectivePlanKey(subscription: { planKey: string; status: string; currentPeriodEnd?: Date | null } | null): PlanKey {
  if (!subscription) return "free";
  const graceEnd = subscription.currentPeriodEnd ? new Date(subscription.currentPeriodEnd.getTime() + PAST_DUE_GRACE_DAYS * 86400000) : null;
  const active = ["active", "trialing"].includes(subscription.status) ||
    (subscription.status === "past_due" && graceEnd !== null && graceEnd > new Date());
  if (active) return (["pro","team","enterprise"].includes(subscription.planKey) ? subscription.planKey : "free") as PlanKey;
  if (subscription.status === "canceled" && subscription.currentPeriodEnd && subscription.currentPeriodEnd > new Date()) {
    return (["pro","team","enterprise"].includes(subscription.planKey) ? subscription.planKey : "free") as PlanKey;
  }
  return "free";
}
export function periodKey(date = new Date()): string {
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
}

export interface RepositoryEntitlementDecision {
  allowed: boolean; used: number; limit: number; reason: string; ownerBypass?: boolean;
}
/** Repository-limit decision. Product rule: the workspace owner is never
 *  locked out of importing into their own workspace by the plan's
 *  repository cap (e.g. a personal workspace that already holds more
 *  projects than the free plan allows). Non-owner members stay capped,
 *  and every other quota (health scans, verification, AI, seats) is
 *  enforced for owners exactly as before. */
export function repositoryEntitlementDecision(plan: Plan, used: number, isWorkspaceOwner: boolean): RepositoryEntitlementDecision {
  const limit = plan.limits.repositories;
  if (isWorkspaceOwner) return { allowed: true, used, limit, reason: "", ownerBypass: true };
  return { allowed: used < limit, used, limit,
    reason: used < limit ? "" : `${plan.name} plan allows ${limit} repositories. Upgrade to add more.` };
}
