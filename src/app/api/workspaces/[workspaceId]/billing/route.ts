import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getAuthenticatedUser, authenticationRequiredResponse } from "@/lib/authz";
import { requireWorkspacePermission } from "@/lib/workspace/service";
import { getPlans, stripeConfigured } from "@/lib/billing/plans";
import { workspacePlan, usageThisPeriod, workspaceSeatLimit } from "@/lib/billing/entitlements";
export async function GET(_req: NextRequest, { params }: { params: Promise<{ workspaceId: string }> }) {
  const user = await getAuthenticatedUser(); if (!user) return authenticationRequiredResponse();
  const { workspaceId } = await params;
  if (!(await requireWorkspacePermission(workspaceId, user.id, "billing:read")))
    return NextResponse.json({ error: { code: "FORBIDDEN", message: "Billing is visible to owners and billing managers." } }, { status: 403 });
  const [subscription, invoices, plan, members, projects] = await Promise.all([
    prisma.subscription.findUnique({ where: { workspaceId } }),
    prisma.invoiceRecord.findMany({ where: { workspaceId }, orderBy: { createdAt: "desc" }, take: 24 }),
    workspacePlan(workspaceId),
    prisma.workspaceMembership.count({ where: { workspaceId, status: "active" } }),
    prisma.project.count({ where: { workspaceId } }),
  ]);
  const usage = { health_scan: await usageThisPeriod(workspaceId, "health_scan"),
    verification: await usageThisPeriod(workspaceId, "verification"), ai_review: await usageThisPeriod(workspaceId, "ai_review") };
  const seats = await workspaceSeatLimit(workspaceId);
  return NextResponse.json({ stripeConfigured: stripeConfigured(), plan: plan.key, limits: plan.limits,
    seats: { limit: seats.limit, used: seats.used, pending: seats.pending, available: Math.max(0, seats.limit - seats.used - seats.pending) },
    subscription, invoices, usage, seatsUsed: members, projects,
    plans: getPlans().map((p) => ({ key: p.key, name: p.name, perSeat: p.perSeat, limits: p.limits,
      displayPrice: p.displayPrice, purchasable: { monthly: Boolean(p.priceIds.monthly), annual: Boolean(p.priceIds.annual) } })) });
}
