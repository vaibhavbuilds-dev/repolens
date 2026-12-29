# Operations

## Scheduled health scans
1. Schedule a job: POST /api/projects/:id/health/scans {schedule:true}.
2. Set `CRON_SECRET` in Vercel env. Point Vercel Cron (or any scheduler) at
   POST /api/cron/health-jobs with `Authorization: Bearer <CRON_SECRET>`.
3. Worker claims durable HealthScanJob rows with a 10-minute lease, bounded
   retries (3) with backoff, expired-lease recovery. One bounded batch (3
   jobs) per call. If scan volume outgrows serverless limits, run the same
   endpoint from an external worker host — the job model is the interface.
## Coverage
CI uploads its report: POST /api/projects/:id/health/coverage
{format, revisionSha, content}. Revision must match the indexed revision.
## Owner configuration still required
Stripe keys/prices/webhook secret, email provider, CRON_SECRET, production
migration baseline approval. See docs/STRIPE_SETUP.md.
