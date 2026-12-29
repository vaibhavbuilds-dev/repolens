import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { getAuthenticatedUser, authenticationRequiredResponse } from "@/lib/authz";
import { requireWorkspacePermission } from "@/lib/workspace/service";
import { getPlan, planPurchasable, stripeConfigured } from "@/lib/billing/plans";
import { createCheckoutSession } from "@/lib/billing/stripe";
export async function POST(req: NextRequest, { params }: { params: Promise<{ workspaceId: string }> }) {
  const user = await getAuthenticatedUser(); if (!user) return authenticationRequiredResponse();
  const { workspaceId } = await params;
  if (!(await requireWorkspacePermission(workspaceId, user.id, "billing:manage")))
    return NextResponse.json({ error: { code: "FORBIDDEN", message: "Only owners/billing managers can subscribe." } }, { status: 403 });
  if (!stripeConfigured()) return NextResponse.json({ error: { code: "BILLING_NOT_CONFIGURED",
    message: "Billing is not configured yet. The owner must add Stripe keys and price IDs (docs/STRIPE_SETUP.md). No charge was made." } }, { status: 503 });
  const body = await req.json().catch(() => null);
  const parsed = z.object({ planKey: z.enum(["pro","team","enterprise"]), interval: z.enum(["monthly","annual"]).default("monthly"),
    seats: z.number().int().min(1).max(500).default(1) }).safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: { code: "VALIDATION", message: "Invalid checkout request." } }, { status: 400 });
  const plan = getPlan(parsed.data.planKey);
  if (!planPurchasable(plan, parsed.data.interval)) return NextResponse.json({ error: { code: "PRICE_NOT_CONFIGURED",
    message: `${plan.name} ${parsed.data.interval} price is not configured. No charge was made.` } }, { status: 503 });
  if (plan.perSeat && parsed.data.seats > plan.limits.members)
    return NextResponse.json({ error: { code: "SEAT_LIMIT", message: `${plan.name} allows at most ${plan.limits.members} seats.` } }, { status: 400 });
  const activeMembers = await prisma.workspaceMembership.count({ where: { workspaceId, status: "active" } });
  if (plan.perSeat && parsed.data.seats < activeMembers)
    return NextResponse.json({ error: { code: "SEAT_LIMIT", message: `Workspace has ${activeMembers} active members; seats cannot be below that.` } }, { status: 400 });
  const existing = await prisma.subscription.findUnique({ where: { workspaceId } });
  if (existing && ["active","trialing"].includes(existing.status))
    return NextResponse.json({ error: { code: "ALREADY_SUBSCRIBED", message: "Workspace already has an active subscription; use the billing portal to change it." } }, { status: 409 });
  const customer = await prisma.billingCustomer.findUnique({ where: { workspaceId } });
  const origin = process.env.NEXT_PUBLIC_APP_URL || new URL(req.url).origin;
  const session = await createCheckoutSession({ priceId: plan.priceIds[parsed.data.interval]!, quantity: plan.perSeat ? parsed.data.seats : 1,
    workspaceId, planKey: plan.key, customerId: customer?.stripeCustomerId,
    successUrl: `${origin}/workspaces/${workspaceId}?billing=success`, cancelUrl: `${origin}/workspaces/${workspaceId}?billing=cancelled` });
  // Note: success redirect does NOT activate entitlements; verified webhook does.
  return NextResponse.json({ checkoutUrl: session.url });
}
