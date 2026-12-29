-- Change 2/3 hardening: additive only. No existing table/column is dropped
-- or altered destructively. Safe to apply on top of the current schema.
-- NOTE: production currently applies schema via `prisma db push` in the
-- Vercel build command. See docs/DATABASE_MIGRATIONS.md before changing that.

ALTER TABLE "VerificationRun" ADD COLUMN IF NOT EXISTS "mergeBaseSha" TEXT;
ALTER TABLE "VerificationRun" ADD COLUMN IF NOT EXISTS "metricsJson" TEXT NOT NULL DEFAULT '{}';
ALTER TABLE "VerificationRun" ADD COLUMN IF NOT EXISTS "verifierVersion" TEXT NOT NULL DEFAULT '2.0.0';
ALTER TABLE "VerificationRun" ADD COLUMN IF NOT EXISTS "ruleSetVersion" TEXT NOT NULL DEFAULT '2.0.0';
ALTER TABLE "VerificationRun" ADD COLUMN IF NOT EXISTS "aiStatus" TEXT NOT NULL DEFAULT 'unavailable';
ALTER TABLE "VerificationRun" ADD COLUMN IF NOT EXISTS "aiProvider" TEXT;
ALTER TABLE "VerificationRun" ADD COLUMN IF NOT EXISTS "aiModel" TEXT;
ALTER TABLE "VerificationRun" ADD COLUMN IF NOT EXISTS "durationMs" INTEGER;
ALTER TABLE "VerificationRun" ADD COLUMN IF NOT EXISTS "executionCompletedAt" TIMESTAMP(3);

ALTER TABLE "VerificationFinding" ADD COLUMN IF NOT EXISTS "ruleKey" TEXT;
ALTER TABLE "VerificationFinding" ADD COLUMN IF NOT EXISTS "origin" TEXT NOT NULL DEFAULT 'deterministic';
ALTER TABLE "VerificationFinding" ADD COLUMN IF NOT EXISTS "sourceSha" TEXT;
ALTER TABLE "VerificationFinding" ADD COLUMN IF NOT EXISTS "snapshotHash" TEXT;
ALTER TABLE "VerificationFinding" ADD COLUMN IF NOT EXISTS "relatedMemoryIdsJson" TEXT NOT NULL DEFAULT '[]';
ALTER TABLE "VerificationFinding" ADD COLUMN IF NOT EXISTS "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

ALTER TABLE "EngineeringMemory" ADD COLUMN IF NOT EXISTS "staleStatus" TEXT NOT NULL DEFAULT 'current';
ALTER TABLE "EngineeringMemory" ADD COLUMN IF NOT EXISTS "staleReason" TEXT;
ALTER TABLE "EngineeringMemory" ADD COLUMN IF NOT EXISTS "supersededById" TEXT;
ALTER TABLE "EngineeringMemory" ADD COLUMN IF NOT EXISTS "authorId" TEXT;
ALTER TABLE "EngineeringMemory" ADD COLUMN IF NOT EXISTS "reviewerId" TEXT;
ALTER TABLE "EngineeringMemory" ADD COLUMN IF NOT EXISTS "version" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "EngineeringMemory" ADD COLUMN IF NOT EXISTS "deletedAt" TIMESTAMP(3);

CREATE TABLE IF NOT EXISTS "VerificationSnapshot" (
    "id" TEXT NOT NULL,
    "runId" TEXT,
    "revisionId" TEXT,
    "projectId" TEXT NOT NULL,
    "pullRequestNumber" INTEGER NOT NULL,
    "path" TEXT NOT NULL,
    "previousPath" TEXT,
    "kind" TEXT NOT NULL,
    "commitSha" TEXT NOT NULL,
    "blobSha" TEXT,
    "contentHash" TEXT,
    "byteCount" INTEGER NOT NULL DEFAULT 0,
    "language" TEXT,
    "status" TEXT NOT NULL,
    "reason" TEXT,
    "retrievedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "VerificationSnapshot_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "CiCheckRecord" (
    "id" TEXT NOT NULL,
    "runId" TEXT NOT NULL,
    "githubCheckId" TEXT,
    "githubRunId" TEXT,
    "name" TEXT NOT NULL,
    "workflowName" TEXT,
    "commitSha" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "conclusion" TEXT,
    "startedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "durationMs" INTEGER,
    "htmlUrl" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CiCheckRecord_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "EngineeringMemoryEvent" (
    "id" TEXT NOT NULL,
    "memoryId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "actorId" TEXT,
    "eventType" TEXT NOT NULL,
    "previousJson" TEXT,
    "nextJson" TEXT,
    "reason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "EngineeringMemoryEvent_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "VerificationRun_pullRequestId_createdAt_idx" ON "VerificationRun"("pullRequestId", "createdAt");
CREATE INDEX IF NOT EXISTS "VerificationRun_headSha_idx" ON "VerificationRun"("headSha");
CREATE INDEX IF NOT EXISTS "VerificationFinding_runId_status_idx" ON "VerificationFinding"("runId", "status");
CREATE INDEX IF NOT EXISTS "VerificationSnapshot_runId_status_idx" ON "VerificationSnapshot"("runId", "status");
CREATE INDEX IF NOT EXISTS "CiCheckRecord_runId_status_idx" ON "CiCheckRecord"("runId", "status");
CREATE INDEX IF NOT EXISTS "EngineeringMemoryEvent_memoryId_createdAt_idx" ON "EngineeringMemoryEvent"("memoryId", "createdAt");

-- Foreign keys are added by Prisma db push / migrate from schema.prisma.
-- They are intentionally not duplicated here to avoid constraint-name drift
-- between the db-push-managed production database and migration history.
