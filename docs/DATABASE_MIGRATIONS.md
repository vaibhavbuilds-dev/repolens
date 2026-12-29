# Database Migrations

Current production reality: the Vercel build command runs
`prisma db push` against Neon, so schema changes apply at deploy time.
That is risky (preview builds can mutate production) but changing it
without owner approval could break deploys, so this PR does not change
the build command.

This change is additive only (new nullable/defaulted columns, three new
tables, new indexes) and ships
`prisma/migrations/20261229030000_change23_hardening/migration.sql`.

Recommended controlled rollout (owner decision):
1. Take a Neon branch/backup.
2. Baseline: `prisma migrate diff` live DB vs schema; mark baseline applied
   only after confirming they match (`prisma migrate resolve --applied`).
3. Apply incremental migration with the direct (non-pooled) connection:
   `DIRECT_URL=... npx prisma migrate deploy`.
4. Remove `prisma db push` from the Vercel build command; keep
   `prisma generate && next build`.
5. Run migrations as an explicit approved step, never in preview builds.
Never use `--accept-data-loss` against production.
