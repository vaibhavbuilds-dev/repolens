# Final production wrap-up

Branch `muse/final-production-wrapup` (workflow branch naming; the prompt's
`feature/final-production-wrapup` was renamed per RepoLens convention).

## Fixed
- Health scan state machine: completed idempotent scans return their result;
  running scans are never reported done; failed/cancelled scans retry as a
  new attempt row with history preserved; a per-project advisory lock in
  the create transaction is the DB-level concurrency guard (a unique
  `activeKey` column made `prisma db push` abort on the existing table
  during Vercel builds); stale running scans are recovered.
- Scheduled worker only marks a job succeeded when the linked scan is
  confirmed completed, and only while it still owns the lease.
- Invitation acceptance is one serializable transaction: verified-email
  identity, seat capacity, single-use claim, membership and audit commit or
  roll back together.
- GitHub verified email is real: `user:email` scope + GitHub `/user/emails`,
  only `verified: true` addresses count; profile email alone never verifies;
  previously verified addresses are not erased by a later empty response.
- Coverage uploads require the exact indexed revision SHA; omitted,
  mismatched and unpinned uploads are rejected; scans only consume
  exact-revision coverage, and the Health UI shows the real value.
- New-code gates reject partial/incomplete/same-revision baselines with
  `insufficient_evidence`; no silent overall fallback. UI labels it
  "new findings vs previous complete scan".
- Audit writes are no longer swallowed; project delete/move and invitation
  acceptance write audit inside the same transaction.
- Usage quotas are reserved atomically (serializable check+insert),
  confirmed on success, released on failure; failed work is not charged and
  retries do not double-charge. Verification, AI review, memory records and
  advanced (new-code) gates are entitlement-checked server-side. BYOK Ask is
  not metered because the user pays their own provider.
- Cursor pagination: projects, audit events, health scans (`nextCursor`).
- UI: quality-gate thresholds editable, project move UI, coverage value.
- Lint runs in CI.

## Still partial / not done (honest)
- No Playwright E2E suite; `scripts/e2e-smoke.mjs` is a public smoke check
  only (landing + login reachable), not authenticated E2E.
- Stripe live/test payment, email provider delivery and cron scheduling
  still need owner configuration (`STRIPE_*`, `EMAIL_PROVIDER_*`,
  `CRON_SECRET` + scheduler) and were not live-tested.
- SSO/OIDC/SAML/SCIM not built.
- Very large repos still partial-scan at caps (labelled, gates treat as
  insufficient evidence).
- Production still uses `prisma db push` in the Vercel build; controlled
  migration baseline remains an owner decision. New columns are additive.
- Python/Java PR symbol diff and head-tree re-indexing remain as before.
