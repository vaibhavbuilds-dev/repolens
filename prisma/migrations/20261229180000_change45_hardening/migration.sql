-- Additive hardening migration. Apply via controlled migrate deploy after
-- verifying baseline; do NOT run against production without owner approval.
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "emailVerified" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "HealthScan" ADD COLUMN IF NOT EXISTS "partial" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "HealthScan" ADD COLUMN IF NOT EXISTS "scannedFiles" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "HealthScan" ADD COLUMN IF NOT EXISTS "totalFiles" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "HealthScan" ADD COLUMN IF NOT EXISTS "truncatedJson" TEXT NOT NULL DEFAULT '{}';
ALTER TABLE "HealthScan" ADD COLUMN IF NOT EXISTS "scoringVersion" TEXT NOT NULL DEFAULT '2.0.0';
ALTER TABLE "HealthScan" ADD COLUMN IF NOT EXISTS "requestedById" TEXT;
ALTER TABLE "HealthFinding" ADD COLUMN IF NOT EXISTS "reviewedById" TEXT;
ALTER TABLE "HealthFinding" ADD COLUMN IF NOT EXISTS "reviewedAt" TIMESTAMP(3);
ALTER TABLE "HealthFinding" ADD COLUMN IF NOT EXISTS "reviewNote" TEXT NOT NULL DEFAULT '';
ALTER TABLE "QualityGateEvaluation" ADD COLUMN IF NOT EXISTS "baselineScanId" TEXT;
ALTER TABLE "QualityGateEvaluation" ADD COLUMN IF NOT EXISTS "baselineRevision" TEXT;
ALTER TABLE "QualityGateEvaluation" ADD COLUMN IF NOT EXISTS "targetRevision" TEXT;
ALTER TABLE "Subscription" ADD COLUMN IF NOT EXISTS "lastEventCreatedAt" TIMESTAMP(3);
ALTER TABLE "Subscription" ADD COLUMN IF NOT EXISTS "lastEventId" TEXT;
ALTER TABLE "BillingEvent" ADD COLUMN IF NOT EXISTS "status" TEXT NOT NULL DEFAULT 'processed';
ALTER TABLE "BillingEvent" ADD COLUMN IF NOT EXISTS "attempts" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "BillingEvent" ADD COLUMN IF NOT EXISTS "eventCreatedAt" TIMESTAMP(3);
ALTER TABLE "BillingEvent" ADD COLUMN IF NOT EXISTS "lastError" TEXT;
CREATE TABLE IF NOT EXISTS "WorkspaceAuditEvent" (
  "id" TEXT NOT NULL, "workspaceId" TEXT NOT NULL, "actorId" TEXT,
  "action" TEXT NOT NULL, "targetType" TEXT NOT NULL DEFAULT '', "targetId" TEXT,
  "metadataJson" TEXT NOT NULL DEFAULT '{}', "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "WorkspaceAuditEvent_pkey" PRIMARY KEY ("id"));
CREATE TABLE IF NOT EXISTS "HealthScanJob" (
  "id" TEXT NOT NULL, "projectId" TEXT NOT NULL, "requestedById" TEXT,
  "scanType" TEXT NOT NULL DEFAULT 'scheduled', "status" TEXT NOT NULL DEFAULT 'pending',
  "idempotencyKey" TEXT NOT NULL, "attempts" INTEGER NOT NULL DEFAULT 0,
  "maxAttempts" INTEGER NOT NULL DEFAULT 3, "runAfter" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "leaseExpiresAt" TIMESTAMP(3), "lockedBy" TEXT, "lastError" TEXT, "scanId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "HealthScanJob_pkey" PRIMARY KEY ("id"));
CREATE TABLE IF NOT EXISTS "CoverageReport" (
  "id" TEXT NOT NULL, "projectId" TEXT NOT NULL, "revisionSha" TEXT, "format" TEXT NOT NULL,
  "lineCoverage" DOUBLE PRECISION, "branchCoverage" DOUBLE PRECISION, "functionCoverage" DOUBLE PRECISION,
  "linesCovered" INTEGER NOT NULL DEFAULT 0, "linesTotal" INTEGER NOT NULL DEFAULT 0,
  "filesJson" TEXT NOT NULL DEFAULT '[]', "uploadedById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CoverageReport_pkey" PRIMARY KEY ("id"));
CREATE UNIQUE INDEX IF NOT EXISTS "HealthScanJob_idempotencyKey_key" ON "HealthScanJob"("idempotencyKey");
CREATE INDEX IF NOT EXISTS "WorkspaceAuditEvent_workspaceId_createdAt_idx" ON "WorkspaceAuditEvent"("workspaceId","createdAt");
CREATE INDEX IF NOT EXISTS "HealthScanJob_status_runAfter_idx" ON "HealthScanJob"("status","runAfter");
CREATE INDEX IF NOT EXISTS "CoverageReport_projectId_createdAt_idx" ON "CoverageReport"("projectId","createdAt");
DO $$ BEGIN
  ALTER TABLE "WorkspaceAuditEvent" ADD CONSTRAINT "WorkspaceAuditEvent_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "WorkspaceAuditEvent" ADD CONSTRAINT "WorkspaceAuditEvent_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "HealthScanJob" ADD CONSTRAINT "HealthScanJob_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "CoverageReport" ADD CONSTRAINT "CoverageReport_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
