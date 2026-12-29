# Quality gates
Default: maxCritical 0, maxHigh 5, maxVulnerableDependencies 0, requireTests true.
Statuses: passed / failed / warning / not_computed / insufficient_evidence (e.g. OSV unavailable).
Custom gates: POST /api/projects/:id/health/quality-gates (owner/admin). New-code scope is stored but
evaluation currently uses the overall scan; PR-linked gate checks are not built yet.
