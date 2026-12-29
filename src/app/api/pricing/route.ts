import { NextResponse } from "next/server";
import { getPlans, stripeConfigured } from "@/lib/billing/plans";
export async function GET() {
  return NextResponse.json({ stripeConfigured: stripeConfigured(),
    plans: getPlans().map((p) => ({ key: p.key, name: p.name, perSeat: p.perSeat, limits: p.limits,
      displayPrice: p.displayPrice, purchasable: { monthly: Boolean(p.priceIds.monthly), annual: Boolean(p.priceIds.annual) } })) });
}
