# Verification and Engineering Memory

## Independent Change Verification
Run PR Impact Intelligence first to ingest a pull request and pin its base/head snapshots. Then open Verification & Engineering Memory and submit the same PR number. Verification reuses the immutable PR revision, changed-file snapshots, and affected-test associations.

The deterministic verifier checks JavaScript/TypeScript snapshots for selected high-signal patterns (dynamic evaluation, raw HTML injection sinks, process execution references), reports test-association gaps, retrieves accepted engineering memories relevant to changed paths, and stores a revision-specific report. These checks are heuristics, not a general static analyzer. Test execution is explicitly marked not run: RepoLens does not execute untrusted repository scripts from a web request.

## Engineering Memory
Categories: architectural decisions, coding conventions, rejected approaches, historical bugs, and implementation notes. Developers add and confirm items; only accepted memories are supplied to agent context.

Agent context endpoint: POST /api/projects/:id/engineering-memory/context
Request: { "task": "...", "filePaths": ["src/..."], "symbols": ["..."], "limit": 12 }.

Retrieval uses bounded keyword/path/symbol matching and does not require an external embedding provider. Provenance distinguishes developer-entered records from inferred content.

## API
- POST/GET /api/projects/:id/verification
- GET/POST /api/projects/:id/engineering-memory
- PATCH/DELETE /api/projects/:id/engineering-memory/:memoryId
- POST /api/projects/:id/engineering-memory/context

All endpoints require an authenticated user who owns the project.

## Database and deployment
Prisma schema adds verification run/finding records and engineering memory records. Apply schema using the repository's controlled database migration/deployment process. Never run destructive schema operations against production.

## Limitations
- Pattern checks are narrow heuristics, not a general-purpose static analyzer.
- Test execution is not performed in the application server; use isolated CI.
- Memory is not auto-extracted from every commit or chat. Developer confirmation is required.
- Retrieval is deterministic keyword-based ranking; semantic embeddings are not currently implemented.
- Verification requires a completed PR Impact Intelligence revision with available snapshots.
