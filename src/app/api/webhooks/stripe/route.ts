import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { verifyStripeSignature, subscriptionStateFromEvent, type StripeEvent } from "@/lib/billing/stripe";
export async function POST(req: NextRequest) {
  const secret = process.env.STRIPE_WEBHOOK_SECRET?.trim();
  if (!secret) return NextResponse.json({ error: "Webhook not configured" }, { status: 503 });
  const raw = await req.text();
  if (!verifyStripeSignature(raw, req.headers.get("stripe-signature"), secret))
    return NextResponse.json({ error: "Invalid signature" }, { status: 400 });
  let event: StripeEvent;
  try { event = JSON.parse(raw) as StripeEvent; } catch { return NextResponse.json({ error: "Malformed JSON" }, { status: 400 }); }
  // Idempotent: duplicate deliveries are acknowledged without re-applying.
  const existing = await prisma.billingEvent.findUnique({ where: { providerEventId: event.id } });
  if (existing) return NextResponse.json({ received: true, duplicate: true });
  const state = subscriptionStateFromEvent(event);
  const obj = event.data.object as Record<string, unknown>;
  await prisma.billingEvent.create({ data: { providerEventId: event.id, eventType: event.type,
    workspaceId: state?.workspaceId ?? null, payloadJson: JSON.stringify({ id: event.id, type: event.type }) } });
  if (state?.workspaceId) {
    const workspace = await prisma.workspace.findUnique({ where: { id: state.workspaceId }, select: { id: true } });
    if (workspace) {
      if (state.stripeCustomerId) await prisma.billingCustomer.upsert({ where: { workspaceId: workspace.id },
        create: { workspaceId: workspace.id, stripeCustomerId: state.stripeCustomerId }, update: { stripeCustomerId: state.stripeCustomerId } }).catch(() => null);
      if (event.type.startsWith("customer.subscription.")) {
        await prisma.subscription.upsert({ where: { workspaceId: workspace.id },
          create: { workspaceId: workspace.id, stripeSubscriptionId: state.stripeSubscriptionId, planKey: state.planKey ?? "free",
            status: state.status, seatQuantity: state.seatQuantity ?? 1, currentPeriodEnd: state.currentPeriodEnd, cancelAtPeriodEnd: state.cancelAtPeriodEnd },
          update: { stripeSubscriptionId: state.stripeSubscriptionId, ...(state.planKey ? { planKey: state.planKey } : {}),
            status: state.status, ...(state.seatQuantity ? { seatQuantity: state.seatQuantity } : {}),
            currentPeriodEnd: state.currentPeriodEnd, cancelAtPeriodEnd: state.cancelAtPeriodEnd } });
        await prisma.workspace.update({ where: { id: workspace.id }, data: { billingState: state.status, ...(state.planKey ? { planKey: state.planKey } : {}) } });
      }
    }
  }
  if (event.type.startsWith("invoice.") && typeof obj.id === "string") {
    const customerId = typeof obj.customer === "string" ? obj.customer : null;
    const customer = customerId ? await prisma.billingCustomer.findUnique({ where: { stripeCustomerId: customerId } }) : null;
    if (customer) await prisma.invoiceRecord.upsert({ where: { stripeInvoiceId: obj.id },
      create: { workspaceId: customer.workspaceId, stripeInvoiceId: obj.id, status: String(obj.status ?? event.type),
        amountDue: typeof obj.amount_due === "number" ? obj.amount_due : 0, amountPaid: typeof obj.amount_paid === "number" ? obj.amount_paid : 0,
        currency: String(obj.currency ?? "usd"), hostedInvoiceUrl: typeof obj.hosted_invoice_url === "string" ? obj.hosted_invoice_url : null,
        invoicePdfUrl: typeof obj.invoice_pdf === "string" ? obj.invoice_pdf : null },
      update: { status: String(obj.status ?? event.type), amountPaid: typeof obj.amount_paid === "number" ? obj.amount_paid : 0 } });
  }
  return NextResponse.json({ received: true });
}
