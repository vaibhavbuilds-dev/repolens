import { createHmac, timingSafeEqual } from "crypto";
// Stripe via official REST API (no SDK dependency added; documented in
// docs/BILLING.md). All calls are server-side; secrets never reach the browser.
// Entitlements are ONLY changed by signature-verified webhook events.
const API = "https://api.stripe.com/v1";
export function stripeSecret(): string | null { return process.env.STRIPE_SECRET_KEY?.trim() || null; }
async function stripePost(path: string, params: Record<string, string>): Promise<Record<string, unknown>> {
  const secret = stripeSecret();
  if (!secret) throw new Error("STRIPE_NOT_CONFIGURED");
  const res = await fetch(`${API}${path}`, {
    method: "POST",
    headers: { authorization: `Bearer ${secret}`, "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(params).toString(),
  });
  const data = (await res.json()) as Record<string, unknown>;
  if (!res.ok) throw new Error(`STRIPE_ERROR:${res.status}`);
  return data;
}
export async function createCheckoutSession(args: {
  priceId: string; quantity: number; workspaceId: string; planKey: string;
  customerId?: string | null; successUrl: string; cancelUrl: string;
}): Promise<{ id: string; url: string }> {
  const params: Record<string, string> = {
    mode: "subscription",
    "line_items[0][price]": args.priceId,
    "line_items[0][quantity]": String(Math.max(1, args.quantity)),
    success_url: args.successUrl, cancel_url: args.cancelUrl,
    "metadata[workspaceId]": args.workspaceId, "metadata[planKey]": args.planKey,
    "subscription_data[metadata][workspaceId]": args.workspaceId,
    "subscription_data[metadata][planKey]": args.planKey,
  };
  if (args.customerId) params.customer = args.customerId;
  const data = await stripePost("/checkout/sessions", params);
  return { id: String(data.id), url: String(data.url) };
}
export async function createPortalSession(customerId: string, returnUrl: string): Promise<{ url: string }> {
  const data = await stripePost("/billing_portal/sessions", { customer: customerId, return_url: returnUrl });
  return { url: String(data.url) };
}
/** Verify Stripe webhook signature (t=...,v1=...) over the RAW body. */
export function verifyStripeSignature(rawBody: string, signatureHeader: string | null, secret: string, toleranceSec = 300, nowSec = Math.floor(Date.now() / 1000)): boolean {
  if (!signatureHeader || !secret) return false;
  const parts = Object.fromEntries(signatureHeader.split(",").map((p) => { const [k, v] = p.split("="); return [k?.trim(), v?.trim()]; }));
  const t = Number(parts.t); const v1 = parts.v1;
  if (!t || !v1 || Math.abs(nowSec - t) > toleranceSec) return false;
  const expected = createHmac("sha256", secret).update(`${t}.${rawBody}`).digest("hex");
  const a = Buffer.from(expected), b = Buffer.from(v1);
  return a.length === b.length && timingSafeEqual(a, b);
}
export interface StripeEvent { id: string; type: string; created?: number; data: { object: Record<string, unknown> } }
import { getPlans } from "./plans";
/** Plan is derived from the configured Stripe Price ID, never client metadata alone. */
export function planKeyFromPriceId(priceId: string | null | undefined): string | null {
  if (!priceId) return null;
  for (const plan of getPlans()) if (plan.priceIds.monthly === priceId || plan.priceIds.annual === priceId) return plan.key;
  return null;
}
/** Pure mapping from a verified event to subscription state. Returns null for
 *  events that must not change entitlements. */
export function subscriptionStateFromEvent(event: StripeEvent): {
  workspaceId: string | null; stripeSubscriptionId: string | null; stripeCustomerId: string | null;
  planKey: string | null; status: string; seatQuantity: number | null; currentPeriodEnd: Date | null; cancelAtPeriodEnd: boolean;
} | null {
  const obj = event.data.object;
  const meta = (obj.metadata ?? {}) as Record<string, string>;
  if (event.type === "checkout.session.completed") {
    // Redirect/session completion alone does NOT activate entitlements; the
    // subscription created/updated event is authoritative. Record customer link only.
    return { workspaceId: meta.workspaceId ?? null, stripeSubscriptionId: typeof obj.subscription === "string" ? obj.subscription : null,
      stripeCustomerId: typeof obj.customer === "string" ? obj.customer : null, planKey: meta.planKey ?? null,
      status: "incomplete", seatQuantity: null, currentPeriodEnd: null, cancelAtPeriodEnd: false };
  }
  if (["customer.subscription.created", "customer.subscription.updated", "customer.subscription.deleted"].includes(event.type)) {
    const items = ((obj.items as Record<string, unknown>)?.data ?? []) as Record<string, unknown>[];
    return { workspaceId: meta.workspaceId ?? null, stripeSubscriptionId: String(obj.id ?? ""),
      stripeCustomerId: typeof obj.customer === "string" ? obj.customer : null,
      planKey: planKeyFromPriceId(((items[0]?.price as Record<string, unknown>)?.id as string) ?? null) ?? meta.planKey ?? null,
      status: event.type.endsWith("deleted") ? "canceled" : String(obj.status ?? "incomplete"),
      seatQuantity: typeof items[0]?.quantity === "number" ? items[0].quantity : null,
      currentPeriodEnd: typeof obj.current_period_end === "number" ? new Date(obj.current_period_end * 1000) : null,
      cancelAtPeriodEnd: Boolean(obj.cancel_at_period_end) };
  }
  return null;
}
