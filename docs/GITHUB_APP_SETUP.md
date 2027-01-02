# GitHub setup: private repos + PR checks/webhooks

## 1. Private repository import (OAuth)
No new app needed. RepoLens now requests the `repo` OAuth scope at GitHub sign-in (`read:user user:email repo`).

- Existing users: sign out and sign in once more, approve the new permission.
- The OAuth token stays inside the encrypted session cookie, is never sent to the browser, and is not stored in the database.
- Revoke any time: GitHub Settings > Applications > RepoLens > Revoke.
- Note: classic OAuth `repo` scope is broad (read/write to repos you can access). RepoLens only reads archives/metadata. A GitHub App with fine-grained read-only permissions (below) is the narrower long-term path.

## 2. PR comment + check (GitHub App) — owner setup, one time
Code is ready; it stays inactive until these env vars exist. Without them the webhook records events and reports `skipped_github_app_not_configured` honestly.

1. GitHub > Settings > Developer settings > GitHub Apps > New GitHub App.
2. Name: RepoLens. Homepage: https://repolens-gray-chi.vercel.app
3. Webhook URL: https://repolens-gray-chi.vercel.app/api/webhooks/github
4. Webhook secret: generate a long random string (e.g. `openssl rand -hex 32`). Keep it private.
5. Permissions (Repository): Contents = Read-only, Metadata = Read-only, Pull requests = Read & write, Issues = Read & write (PR comments), Checks = Read & write.
6. Subscribe to events: Pull request.
7. Create the app, then Generate a private key (downloads a .pem file). Keep it private.
8. In Vercel project > Settings > Environment Variables (Production), add:
   - `GITHUB_WEBHOOK_SECRET` = the secret from step 4
   - `GITHUB_APP_ID` = numeric App ID from the app page
   - `GITHUB_APP_PRIVATE_KEY` = full .pem contents (newlines may be pasted as \n)
   Never paste these values in chat or code.
9. Redeploy production in Vercel (Deployments > latest > Redeploy) so env vars take effect.
10. Install the app on a repository that is already imported into RepoLens (app page > Install App > choose repos).
11. Open a test PR in that repo. Expect: a "RepoLens impact check" comment and a neutral "RepoLens impact" check. Neutral is deliberate — it is information, not a pass/fail gate.

## 3. Retention cron
Set `CRON_SECRET` in Vercel and schedule a daily POST to `/api/cron/retention` with header `Authorization: Bearer <CRON_SECRET>` (e.g. Vercel Cron or any scheduler). Windows are in docs/PRIVACY.md.
