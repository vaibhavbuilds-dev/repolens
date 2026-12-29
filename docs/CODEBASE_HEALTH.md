# Codebase Health (Change 4)
Manual scan from the project sidebar ("Codebase Health") or `POST /api/projects/:id/health/scans`.
Reuses the existing index (files/symbols/dependency graph); never executes repo code, never re-clones.
Dimensions: maintainability, reliability, security, dependency, testing, architecture, documentation,
complexity, technical debt, evolution. Each score ships with measurement completeness; missing data is
`not_available`/`failed`, never zero. OSV (api.osv.dev querybatch) checks npm/PyPI/Maven/Go/crates.io/NuGet
manifests; provider failure => vulnerability count unknown, not zero. Coverage is unavailable unless a
coverage report exists (none is ingested yet) and is never fabricated. Discovered tests != executed tests;
CI evidence comes from verification check records. History is append-only; trends need >=2 scans.
Quality gates: default gate auto-created; custom gates via API (project:manage). Scheduled/background
scans and .repolens.yml config are NOT built yet.
