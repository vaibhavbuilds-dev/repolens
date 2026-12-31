# Billing
Stripe via official REST API (no SDK dependency added — deliberate, documented). Hosted Checkout +
Customer Portal; no card data stored. Entitlements change ONLY on signature-verified, idempotent
webhook events (BillingEvent unique providerEventId); checkout redirect alone activates nothing.
Plans/limits in src/lib/billing/plans.ts; prices come from Stripe Price IDs + owner-configured display
text, never invented. Without STRIPE_SECRET_KEY/prices, billing UI shows "not configured" and checkout
returns 503 — no fake payment or entitlement. Usage metering is append-only with idempotency keys.
Downgrade/expiry preserves all data; premium operations are restricted with a clear explanation.

Repository limit exception: the workspace owner (personal or team) is never
blocked from importing a repository into their own workspace by the plan's
repository cap — a workspace that already holds more projects than the free
plan allows must not lock its owner out. Non-owner members remain capped by
the plan, and all other quotas (health scans, verification, AI reviews,
seats) are enforced for owners unchanged.
