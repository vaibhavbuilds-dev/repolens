# PR Impact Intelligence — gap analysis (spec vs PR #22/#23 vs this change)

Base branch note: the master specs name `staging/antigravity-import` and forbid
touching `main`. That is stale. The consolidated application lives on `main`,
production deploys from `main`, and PRs #17–#23 merged there. This work
branches from latest `main`; only the owner merges. Production DB is Neon
Postgres, not SQLite.

## Already done in PR #22 / #23 (not redone)

- Revision-aware persistence keyed by base/head SHAs (5 Prisma models).
- GitHub PR metadata + changed-file ingestion, bounded (300 files, 40 AST
  snapshots, 100 KB/file, concurrency 3, timeouts).
- TS/JS AST symbol diff (added/removed/modified) with line evidence.
- Reverse dependency traversal (depth 5, 1,000-path cap), test association.
- Risk score, severity, confidence kept separate; limitations disclosed.
- History read API, finding lifecycle (open/accepted/dismissed/fixed).
- Dashboard entry, ownership checks on routes, CI workflow
  (prisma validate/generate/db push, typecheck, tests, build).
- PR #23: fixed JS/TS snapshot extension regex.

## Gaps found against both specs, addressed in this change

| Spec requirement | Gap | This change |
|---|---|---|
| Blast-radius graph (Part 9 / §7) | Report list only, no graph | Interactive SVG graph: changed/direct/transitive/test nodes, verified solid vs inferred dashed, hover highlight, node + edge evidence panel, zoom/pan/fit/reset/search, direct/transitive/verified-only filters, keyboard node list, 160-node render cap |
| PR selection (§3) | Number input only | PR list endpoint + UI list with state filter and search by number/title/author; number input kept |
| Report tabs (§4/§18) | Single scrolling report | Overview / Changed Files / Blast Radius / Execution Paths / Test Impact / Architecture / Findings / History tabs |
| Merge-base comparison (Part 5.3) | Base snapshots from base tip | Merge-base resolved via GitHub compare API, used for snapshots + revision key, stored (`mergeBaseSha`, nullable) |
| Execution paths (Part 10) | Not present | Dependency chains read entry-side first; labelled complete only when outermost step is route/entry-like, otherwise explicitly partial |
| Architecture/API/DB impact (Part 12) | Endpoint bonus in score only | Rule-based findings: public interface, API contract, database schema/migration, config, dependency manifest, circular dependency, test-coverage gap; file category classification |
| Findings UX (Part 13/18.9) | Static list | Search + severity/confidence filters, acknowledge/dismiss/reopen wired to existing lifecycle API, suggested investigation per finding |
| History compare (18.10) | API only | History tab: revision list + latest-vs-previous new/gone findings |
| Progress (16.3) | Spinner only | Elapsed time + named pipeline stages, no invented percentage |
| Explainability (Part 8/14) | Score without factors | Risk factors list + deterministic evidence-only explanation (no AI provider configured; stated in UI text) |
| Test relevance (Part 11) | Flat list | Directly/indirectly/potentially relevant classification; discovery vs execution stated |
| Golden fixtures (Part 20) | 3 tests | Added graph/execution, category findings, cycle, test-relevance fixtures |

## Still incomplete (honest list, next milestones)

- Symbol diff is TS/JS only; Python/Java symbols are not diffed.
- Impact graph comes from the currently indexed project graph; the PR head
  tree is not re-indexed, so new relationships added by the PR can be missed.
- No GitHub webhooks, no background job queue (analysis is synchronous,
  bounded), no PR comment posting.
- No AI explanation layer (no provider key configured); deterministic
  explanation only. BYOK remains a separate planned feature.
- No blast-radius clustering for very large graphs beyond node caps/filters;
  no saved graph layouts.
- Risk model is rule-based and not statistically calibrated; no
  precision/recall evaluation on labelled real PRs yet.
- Findings export, team metrics/feedback loop, and commercial validation
  (Part 22) are not implemented.
- Changed-file diff view shows metadata + symbol evidence, not a full
  unified diff renderer (patch is stored but not rendered line-by-line).

## Database note

`PullRequestRevision.mergeBaseSha` is a new nullable column. On deploy, the
Vercel build runs `prisma db push`, which adds the column; existing rows keep
working (null = not recorded). No data is deleted.
