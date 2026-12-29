# Permanent Engineering Memory

Lifecycle: proposed → under_review → accepted/rejected; accepted →
superseded/deprecated; rejected → proposed only via explicit re-propose.
New memories always start `proposed`; the create API ignores any client
attempt to set `accepted`. Acceptance records reviewer + verifiedAt.
Supersession links old↔new transactionally and preserves both.
Archive is a soft delete; every transition/edit writes an
`EngineeringMemoryEvent` audit row.

Retrieval is explainable hybrid: exact file-path match, exact symbol match,
keyword IDF scoring, status/staleness weighting. It is **not** semantic or
vector search; pgvector was not added because Neon extension availability
and an embedding provider are not confirmed. Only accepted, current
memories enter agent context (`POST .../engineering-memory/context`), with
per-memory retrieval explanations and excluded counts.

Historical extraction (`POST .../engineering-memory/extract`) scans merged
PRs and creates proposed candidates with provenance (PR URL, merge commit).
It is deterministic, idempotent by source URL, and never auto-accepts.
