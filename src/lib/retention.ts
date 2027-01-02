/** Data-retention windows (days). Projects and account data are kept until
 *  the owner deletes them; only operational records expire automatically. */
export const RETENTION_DAYS = {
  webhookEvents: 90,
  expiredInvitations: 30,
  analysisRuns: 180,
  auditEvents: 365,
} as const;

export function retentionCutoff(days: number, now = new Date()): Date {
  return new Date(now.getTime() - days * 24 * 60 * 60 * 1000);
}
