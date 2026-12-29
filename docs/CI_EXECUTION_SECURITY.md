# CI Execution Security

RepoLens never executes untrusted repository code in the web server.
Execution evidence is read from GitHub check runs for the exact head SHA
(`GET /repos/{owner}/{repo}/commits/{sha}/check-runs`) and stored in
`CiCheckRecord`. Discovered tests, associated tests and executed CI checks
are separate states; `not_run` is never displayed as passed.

Rules kept: no `pull_request_target` with secrets for untrusted code, no
production credentials in PR jobs, minimal workflow permissions, pinned
actions where practical. Webhook ingestion and a RepoLens-owned isolated
runner are not implemented; GitHub Actions remains the executor.
