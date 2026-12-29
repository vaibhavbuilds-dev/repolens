# Security notes (Changes 4+5)
Workspace-scoped queries everywhere; cross-workspace IDs return 403/404. Invitation tokens stored as
SHA-256 hashes, single-use, expiring. Stripe webhook signature verified over raw body with replay
tolerance + idempotent event store. Secrets masked in health findings. Rate limits on scan/invite.
Known limits: in-process rate limiter (per serverless instance), no SSO, no audit-export yet.
