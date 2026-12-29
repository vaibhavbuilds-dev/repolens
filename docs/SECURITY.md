# Security notes (hardening)

- Project DELETE requires `project:manage` (viewer/analyst cannot delete).
- Mutation routes use narrow permissions: analysis:run, memory:contribute,
  memory:approve, health:run, project:manage, billing:manage.
- Billing manager has no project/source access (server-enforced).
- Invitations: hashed token, 7-day expiry, single-use atomic claim, verified
  email must match the invited email (case-insensitive), role escalation and
  last-owner removal/demotion blocked, ownership only via transfer.
- Stripe webhook: signature over raw body; event + state changes in one
  transaction (retry-safe); duplicate processed events acknowledged; older
  events cannot overwrite newer subscription state; plan derived from
  configured Price ID; checkout redirect never activates entitlements.
- Health: repo code never executed; secrets masked; OSV failure = unknown,
  never zero; coverage only from uploaded reports matched to revision;
  `.repolens.yml` strict subset, no command execution.
- Cron worker requires `CRON_SECRET` bearer; never exposed to browser.
- OIDC/SSO: NOT implemented. No SAML/SCIM. Do not claim enterprise SSO.
- Known limits: in-process rate limiter (per serverless instance), invitation
  email needs owner-configured provider, Stripe needs owner keys/prices.
