# Database migrations — reality check (2026-12-29)

- Prisma 6.19.3, PostgreSQL on Neon. Tracked migrations live in
  `prisma/migrations/` (Change 2/3, Change 4/5, hardening).
- **Current production deploy reality:** the Vercel project build command was
  set by the owner to `npx prisma db push && npm run build` (package.json
  `build` itself is only `prisma generate && next build`). That means merging
  a schema change applies additive tables/columns at deploy. This is NOT the
  long-term workflow.
- Safe path: verify the live schema matches `prisma/schema.prisma`, baseline
  migrations against it, test `prisma migrate deploy` on a Neon dev branch,
  then change the Vercel build command to stop mutating production and run
  migrations as an explicit owner-approved step with DIRECT_URL.
- Never run `prisma db push --accept-data-loss`, `migrate reset`, or
  destructive SQL against production. CI uses an ephemeral Postgres service
  (`db push --accept-data-loss` there is CI-only, never production).
