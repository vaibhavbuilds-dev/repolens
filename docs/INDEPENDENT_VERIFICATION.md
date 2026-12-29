# Independent Change Verification

Verification re-fetches changed source from GitHub at the exact merge-base
and head commit SHAs pinned by PR Impact. Stored `baseContent`/`headContent`
are deliberately null (source is never retained in the database), so the
previous implementation could review empty source — that P0 is fixed:
missing snapshots make readiness `insufficient_evidence` and the static
review check `not_run`, never `passed`.

- Snapshot metadata (path, kind, commit SHA, blob SHA, SHA-256 hash, bytes,
  language, status/reason) is stored in `VerificationSnapshot`; content is not.
- Added files need no base snapshot; removed files need no head snapshot;
  renamed files read the old path at merge-base and new path at head.
- Bounded: concurrency 3, 200 KB/file, 60 files, 12 s/request.
  404/rate-limit/timeout/binary/oversized/unsupported are explicit statuses.
- Languages: TypeScript/JavaScript, Python, Java via existing parsers.
  Unsupported files are counted, never labelled verified.
- Metrics are separate: source coverage, symbol coverage, rule coverage,
  tests discovered vs CI-executed, memories evaluated, AI status.
  The 0–100 score is a documented heuristic with listed factors, not a
  merge-safety probability.
- Readiness: insufficient_evidence, verification_failed,
  changes_require_attention, ready_with_warnings, ready_for_review.
- Every run is a new immutable row; re-verification never overwrites history.
