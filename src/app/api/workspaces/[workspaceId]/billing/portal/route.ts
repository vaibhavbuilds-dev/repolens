import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getAuthenticatedUser, authenticationRequiredResponse } from "@/lib/authz";
import { requireWorkspacePermission } from "@/lib/workspace/service";
import { stripeConfigured } from "@/lib/billing/plans";
import { createPortalSession } from "@/lib/billing/stripe";
export async function POST(req: NextRequest, { params }: { params: Promise<{ workspaceId: string }> }) {
  const user = await getAuthenticatedUser(); if (!user) return authenticationRequiredResponse();
  const { workspaceId } = await params;
  if (!(await requireWorkspacePermission(workspaceId, user.id, "billing:manage")))
    return NextResponse.json({ error: { code: "FORBIDDEN", message: "Only owners/billing managers can manage billing." } }, { status: 403 });
  if (!stripeConfigured()) return NextResponse.json({ error: { code: "BILLING_NOT_CONFIGURED", message: "Billing is not configured yet." } }, { status: 503 });
  const customer = await prisma.billingCustomer.findUnique({ where: { workspaceId } });
  if (!customer) return NextResponse.json({ error: { code: "NO_CUSTOMER", message: "No billing customer yet. Subscribe first." } }, { status: 404 });
  const origin = process.env.NEXT_PUBLIC_APP_URL || new URL(req.url).origin;
  const session = await createPortalSession(customer.stripeCustomerId, `${origin}/workspaces/${workspaceId}`);
  return NextResponse.json({ portalUrl: session.url });
}
