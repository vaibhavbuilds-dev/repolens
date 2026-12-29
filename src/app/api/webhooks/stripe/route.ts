import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { verifyStripeSignature, subscriptionStateFromEvent, type StripeEvent } from "@/lib/billing/stripe";
import { auditWorkspace } from "@/lib/workspace/service";

/** Stripe webhook: signature-verified, atomic, recoverable, order-safe.
 *  The BillingEvent row and all state changes commit in ONE transaction, so a
 *  failure rolls everything back and Stripe's retry reprocesses cleanly —
 *  an event is never recorded-but-unapplied. Duplicate deliveries of a
 *  processed event are acknowledged; older events cannot overwrite newer
 *  subscription state. */
export async function POST(req: NextRequest) {
  const secret = process.env.STRIPE_WEBHOOK_SECRET?.trim();
  if (!secret) return NextResponse.json({ error: "Webhook not configured" }, { status: 503 });
  const raw = await req.text();
  if (!verifyStripeSignature(raw, req.headers.get("stripe-signature"), secret))
    return NextResponse.json({ error: "Invalid signature" }, { status: 400 });
  let event: StripeEvent;
  try { event = JSON.parse(raw) as StripeEvent; } catch { return NextResponse.json({ error: "Malformed JSON" }, { status: 400 }); }
  if (!event.id || !event.type) return NextResponse.json({ error: "Malformed event" }, { status: 400 });
  const eventCreatedAt = typeof event.created === "number" ? new Date(event.created * 1000) : null;
  const state = subscriptionStateFromEvent(event);
  const obj = event.data.object as Record<string, unknown>;
  try {
    const outcome = await prisma.$transaction(async (tx) => {
      const existing = await tx.billingEvent.findUnique({ where: { providerEventId: event.id } });
      if (existing?.status === "processed") return "duplicate" as const;
      if (existing) await tx.billingEvent.update({ where: { id: existing.id },
        data: { status: "processing", attempts: { increment: 1 }, eventCreatedAt } });
      else await tx.billingEvent.create({ data: { providerEventId: event.id, eventType: event.type,
        workspaceId: state?.workspaceId ?? null, status: "processing", eventCreatedAt,
        payloadJson: JSON.stringify({ id: event.id, type: event.type }) } });
      if (state?.workspaceId) {
        const workspace = await tx.workspace.findUnique({ where: { id: state.workspaceId }, select: { id: true } });
        if (workspace) {
          if (state.stripeCustomerId) await tx.billingCustomer.upsert({ where: { workspaceId: workspace.id },
            create: { workspaceId: workspace.id, stripeCustomerId: state.stripeCustomerId },
            update: { stripeCustomerId: state.stripeCustomerId } });
          if (event.type.startsWith("customer.subscription.")) {
            const current = await tx.subscription.findUnique({ where: { workspaceId: workspace.id } });
            const stale = Boolean(eventCreatedAt && current?.lastEventCreatedAt && eventCreatedAt < current.lastEventCreatedAt);
            if (!stale) {
              await tx.subscription.upsert({ where: { workspaceId: workspace.id },
                create: { workspaceId: workspace.id, stripeSubscriptionId: state.stripeSubscriptionId, planKey: state.planKey ?? "free",
                  status: state.status, seatQuantity: state.seatQuantity ?? 1, currentPeriodEnd: state.currentPeriodEnd,
                  cancelAtPeriodEnd: state.cancelAtPeriodEnd, lastEventCreatedAt: eventCreatedAt, lastEventId: event.id },
                update: { stripeSubscriptionId: state.stripeSubscriptionId, ...(state.planKey ? { planKey: state.planKey } : {}),
                  status: state.status, ...(state.seatQuantity ? { seatQuantity: state.seatQuantity } : {}),
                  currentPeriodEnd: state.currentPeriodEnd, cancelAtPeriodEnd: state.cancelAtPeriodEnd,
                  lastEventCreatedAt: eventCreatedAt, lastEventId: event.id } });
              await tx.workspace.update({ where: { id: workspace.id }, data: { billingState: state.status, ...(state.planKey ? { planKey: state.planKey } : {}) } });
            }
          }
        }
      }
      if (event.type.startsWith("invoice.") && typeof obj.id === "string") {
        const customerId = typeof obj.customer === "string" ? obj.customer : null;
        const customer = customerId ? await tx.billingCustomer.findUnique({ where: { stripeCustomerId: customerId } }) : null;
        if (customer) await tx.invoiceRecord.upsert({ where: { stripeInvoiceId: obj.id },
          create: { workspaceId: customer.workspaceId, stripeInvoiceId: obj.id, status: String(obj.status ?? event.type),
            amountDue: typeof obj.amount_due === "number" ? obj.amount_due : 0, amountPaid: typeof obj.amount_paid === "number" ? obj.amount_paid : 0,
            currency: String(obj.currency ?? "usd"), hostedInvoiceUrl: typeof obj.hosted_invoice_url === "string" ? obj.hosted_invoice_url : null,
            invoicePdfUrl: typeof obj.invoice_pdf === "string" ? obj.invoice_pdf : null },
          update: { status: String(obj.status ?? event.type), amountPaid: typeof obj.amount_paid === "number" ? obj.amount_paid : 0 } });
      }
      await tx.billingEvent.update({ where: { providerEventId: event.id },
        data: { status: "processed", processedAt: new Date(), lastError: null } });
      return "processed" as const;
    });
    if (outcome === "processed" && state?.workspaceId && event.type.startsWith("customer.subscription."))
      await auditWorkspace(state.workspaceId, null, "billing.subscription_changed", "subscription", state.stripeSubscriptionId, { status: state.status, planKey: state.planKey });
    return NextResponse.json({ received: true, duplicate: outcome === "duplicate" });
  } catch (err) {
    // Transaction rolled back: nothing recorded as applied, Stripe retry is safe.
    return NextResponse.json({ error: "Processing failed; retry" }, { status: 500 });
  }
}
