# Usage metering
UsageEvent is append-only, idempotency-key unique (retries never double-count), period = UTC month.
Tracked: health_scan (wired). verification/ai_review counters exist; wiring those call sites is pending.
Entitlement checks are server-side (src/lib/billing/entitlements.ts).
