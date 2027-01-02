# Privacy & data retention

Public page: /privacy. Summary:

- Stored: GitHub identity, imported repo files + static analysis, workspaces, usage, encrypted BYOK Gemini key if added.
- Private repos: user OAuth token only in encrypted session cookie, never in browser JS, never in DB. Revoke in GitHub Settings > Applications.
- Public demo (/demo): bundled sample, no login, read-only, no user data.
- AI: user's own Gemini key; snippets sent to Google only for that answer.
- Retention: projects/account until owner deletes; webhook records 90 days; expired invitations 30 days; analysis runs 180 days; audit events 365 days. Purge: POST /api/cron/retention with CRON_SECRET.
- Deletion: project delete cascades its data; DELETE /api/settings/account deletes the account and owned data.
- Code is never executed; data is never sold; GitHub password is never asked.
