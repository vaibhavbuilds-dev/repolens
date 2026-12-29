import { randomUUID } from "crypto";
import { prisma } from "@/lib/db";
import { analyzeHealth, evaluateGate, evaluateNewCodeGate, isValidBaseline, parseManifests, parseRepolensConfig, DEFAULT_GATE, type GateConditions } from "./engine";
import { queryOsv } from "./osv";
import { reserveUsage, confirmUsage, releaseUsage } from "@/lib/billing/entitlements";

const PAGE = 1000;
const MAX_FILES = 10000, MAX_SYMBOLS = 25000, MAX_EDGES = 50000;

/** Paginated index loading with explicit truncation accounting. A capped
 *  query is never presented as a complete scan. */
async function loadIndex(projectId: string) {
  const [totalFiles, totalSymbols, totalEdges] = await Promise.all([
    prisma.repositoryFile.count({ where: { projectId } }),
    prisma.symbol.count({ where: { projectId } }),
    prisma.dependency.count({ where: { projectId } }),
  ]);
  const files: Awaited<ReturnType<typeof prisma.repositoryFile.findMany>> = [];
  for (let skip = 0; skip < Math.min(totalFiles, MAX_FILES); skip += PAGE) {
    files.push(...await prisma.repositoryFile.findMany({ where: { projectId }, skip, take: PAGE, orderBy: { path: "asc" } }));
  }
  const symbols = await prisma.symbol.findMany({ where: { projectId }, take: MAX_SYMBOLS,
    select: { name: true, kind: true, startLine: true, endLine: true, exported: true, file: { select: { path: true } } } });
  const edges = await prisma.dependency.findMany({ where: { projectId }, take: MAX_EDGES,
    select: { sourcePath: true, targetPath: true, targetExternal: true, kind: true, confidence: true } });
  return { files, symbols, edges, totalFiles,
    truncated: { files: Math.max(0, totalFiles - files.length),
      symbols: Math.max(0, totalSymbols - symbols.length),
      dependencies: Math.max(0, totalEdges - edges.length) } };
}

/** Run a health scan over the existing index.
 *  Identity: each intentional scan is distinct; a client-supplied
 *  idempotencyKey makes retries return the same operation. Concurrent scans
 *  for the same project+revision are rejected instead of duplicating rows. */
export async function runHealthScan(projectId: string, userId: string, scanType = "manual", clientKey?: string) {
  const project = await prisma.project.findFirst({ where: { id: projectId }, select: { id: true, workspaceId: true, commitHash: true, defaultBranch: true, docIssuesJson: true } });
  if (!project) throw new Error("PROJECT_NOT_FOUND");
  const baseKey = clientKey ? `health:${projectId}:${clientKey}` : `health:${projectId}:${randomUUID()}`;
  // State machine: completed idempotent op returns its result; running is
  // never reported as done; failed/cancelled genuinely retries as a NEW
  // attempt row (history preserved), never returns the old failed scan.
  let idempotencyKey = baseKey, attempt = 1, retryOfId: string | null = null;
  for (;;) {
    const existing = await prisma.healthScan.findUnique({ where: { idempotencyKey } });
    if (!existing) break;
    if (existing.status === "completed") return existing;
    if (existing.status === "running" && existing.startedAt > new Date(Date.now() - 15 * 60_000)) {
      const e = new Error("A health scan is already running for this project.") as Error & { code?: string }; e.code = "SCAN_IN_PROGRESS"; throw e;
    }
    if (existing.status === "running") // stale: recover, do not block forever
      await prisma.healthScan.updateMany({ where: { id: existing.id, status: "running" },
        data: { status: "failed", stage: "failed", activeKey: null, completedAt: new Date(), errorMessage: "Stale running scan recovered (worker presumed crashed)." } });
    attempt = existing.attempt + 1; retryOfId = existing.id;
    idempotencyKey = `${baseKey}:attempt:${attempt}`;
  }
  // Stale active scans for this project must not block new scans.
  await prisma.healthScan.updateMany({ where: { projectId, status: "running", startedAt: { lte: new Date(Date.now() - 15 * 60_000) } },
    data: { status: "failed", stage: "failed", activeKey: null, completedAt: new Date(), errorMessage: "Stale running scan recovered." } });
  const usageKey = `usage:health:${idempotencyKey}`;
  if (project.workspaceId) {
    const ent = await reserveUsage({ workspaceId: project.workspaceId, userId, projectId, kind: "health_scan", idempotencyKey: usageKey });
    if (!ent.allowed) { const e = new Error(ent.reason) as Error & { code?: string }; e.code = "ENTITLEMENT_LIMIT"; throw e; }
  }
  let scan;
  try {
    // DB-level guard: per-project advisory lock inside the create
    // transaction, so concurrent creators cannot both win. (A unique
    // activeKey column made `prisma db push` abort on the existing
    // HealthScan table during Vercel builds.)
    scan = await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`health-scan:${projectId}`}))`;
      const active = await tx.healthScan.findFirst({ where: { activeKey: projectId, status: "running" } });
      if (active) { const e = new Error("A health scan is already running for this project.") as Error & { code?: string }; e.code = "SCAN_IN_PROGRESS"; throw e; }
      return tx.healthScan.create({
        data: { projectId, revisionSha: project.commitHash, branch: project.defaultBranch, scanType, idempotencyKey,
          activeKey: projectId, attempt, retryOfId,
          status: "running", stage: "loading_index", requestedById: userId, scannerVersion: "2.0.0", ruleSetVersion: "2.0.0", scoringVersion: "2.0.0" },
      });
    });
  } catch (err) {
    await releaseUsage(usageKey).catch(() => null); // scan never started
    if ((err as { code?: string })?.code === "P2002") {
      const e = new Error("A health scan is already running for this project.") as Error & { code?: string }; e.code = "SCAN_IN_PROGRESS"; throw e;
    }
    throw err;
  }
  const started = Date.now();
  try {
    const { files, symbols, edges, totalFiles, truncated } = await loadIndex(projectId);
    const partial = truncated.files > 0 || truncated.symbols > 0 || truncated.dependencies > 0;
    // CI evidence matched to THIS revision only; stale checks never count.
    const ciRows = project.commitHash ? await prisma.ciCheckRecord.findMany({
      where: { commitSha: project.commitHash, run: { projectId } },
      select: { name: true, conclusion: true }, take: 500 }).catch(() => []) : [];
    const ciByName = new Map<string, string | null>();
    for (const r of ciRows) ciByName.set(r.name, r.conclusion);
    const ciValues = [...ciByName.values()];
    const ci = ciValues.length ? { total: ciValues.length,
      passed: ciValues.filter((c) => c === "success").length,
      failed: ciValues.filter((c) => c === "failure").length } : null;
    // Coverage only from the exact pinned revision; unpinned = none.
    const coverageRow = project.commitHash ? await prisma.coverageReport.findFirst({
      where: { projectId, revisionSha: project.commitHash },
      orderBy: { createdAt: "desc" } }) : null;
    const configFile = files.find((f) => /(^|\/)\.repolens\.ya?ml$/.test(f.path));
    const config = parseRepolensConfig(configFile?.content ?? null);
    const visibleFiles = config.excludePaths.length
      ? files.filter((f) => !config.excludePaths.some((p) => f.path.startsWith(p.replace(/\*+$/, "")))) : files;
    await prisma.healthScan.update({ where: { id: scan.id }, data: { stage: "dependency_advisories" } });
    const osv = await queryOsv(parseManifests(visibleFiles));
    await prisma.healthScan.update({ where: { id: scan.id }, data: { stage: "analyzing" } });
    let docIssues: unknown[] = []; try { docIssues = JSON.parse(project.docIssuesJson || "[]"); } catch { docIssues = []; }
    const result = analyzeHealth({
      files: visibleFiles, symbols: symbols.map((s) => ({ ...s, filePath: s.file.path })), edges,
      docIssues, ci, revisionSha: project.commitHash, truncated, config,
      coverage: coverageRow ? { lineCoverage: coverageRow.lineCoverage, branchCoverage: coverageRow.branchCoverage, format: coverageRow.format } : null,
    }, osv);
    const previous = await prisma.healthScan.findFirst({ where: { projectId, status: "completed", id: { not: scan.id } },
      orderBy: { startedAt: "desc" }, select: { id: true, revisionSha: true, status: true, partial: true, completeness: true } });
    const baselineValid = isValidBaseline(previous, project.commitHash);
    const prevFindings = previous ? await prisma.healthFinding.findMany({ where: { scanId: previous.id },
      select: { findingKey: true, status: true, reviewedById: true, reviewedAt: true, reviewNote: true, firstDetectedAt: true } }) : [];
    const prevByKey = new Map(prevFindings.map((f) => [f.findingKey, f]));
    const nowKeys = new Set(result.findings.map((f) => f.findingKey));
    const newFindings = [...nowKeys].filter((k) => !prevByKey.has(k)).length;
    const resolvedFindings = [...prevByKey.keys()].filter((k) => !nowKeys.has(k)).length;
    await prisma.$transaction([
      prisma.healthMetric.createMany({ data: result.metrics.map((m) => ({ scanId: scan.id, ...m })) }),
      prisma.healthFinding.createMany({ data: result.findings.slice(0, 2000).map((f) => {
        const prev = prevByKey.get(f.findingKey);
        // Preserve human review decisions across scans for stable findings;
        // a previously resolved/fixed finding that reappears is reopened.
        const status = prev && ["accepted", "dismissed"].includes(prev.status) ? prev.status
          : prev && ["fixed", "resolved"].includes(prev.status) ? "reopened" : "open";
        return { scanId: scan.id, findingKey: f.findingKey, category: f.category, severity: f.severity, confidence: f.confidence,
          title: f.title, description: f.description, impact: f.impact, filePath: f.filePath, symbolName: f.symbolName,
          startLine: f.startLine, endLine: f.endLine, evidenceJson: JSON.stringify(f.evidence), ruleId: f.ruleId,
          remediation: f.remediation, effortEstimate: f.effortEstimate, status,
          reviewedById: prev?.reviewedById ?? null, reviewedAt: prev?.reviewedAt ?? null, reviewNote: prev?.reviewNote ?? "",
          firstDetectedAt: prev?.firstDetectedAt ?? new Date() };
      }) }),
      prisma.healthDependency.createMany({ data: result.dependencies.slice(0, 2000).map((d) => ({
        scanId: scan.id, ecosystem: d.ecosystem, packageName: d.packageName, declaredVersion: d.declaredVersion,
        resolvedVersion: d.resolvedVersion, direct: d.direct, manifestPath: d.manifestPath, license: d.license,
        advisoryStatus: d.advisoryStatus, vulnerabilityIdsJson: JSON.stringify(d.vulnerabilityIds),
        advisoriesJson: JSON.stringify(d.advisories), fixedVersion: d.fixedVersion, lastCheckedAt: new Date() })) }),
    ]);
    let gates = await prisma.qualityGate.findMany({ where: { projectId, enabled: true } });
    if (!gates.length) gates = [await prisma.qualityGate.create({ data: { projectId, name: "Default quality gate", conditionsJson: JSON.stringify(DEFAULT_GATE) } })];
    for (const gate of gates) {
      let conditions: GateConditions = DEFAULT_GATE;
      try { conditions = JSON.parse(gate.conditionsJson); } catch { /* keep default */ }
      const evaluation = gate.scope === "new_code"
        ? evaluateNewCodeGate(conditions, result, previous ? new Set(prevByKey.keys()) : null, baselineValid && !partial)
        : partial ? { status: "insufficient_evidence", details: [{ condition: "completeness", passed: null, actual: "partial scan (truncated index)", threshold: "complete scan" }] }
        : evaluateGate(conditions, result);
      await prisma.qualityGateEvaluation.upsert({
        where: { gateId_scanId: { gateId: gate.id, scanId: scan.id } },
        create: { gateId: gate.id, scanId: scan.id, status: evaluation.status, detailsJson: JSON.stringify(evaluation.details),
          baselineScanId: gate.scope === "new_code" ? previous?.id ?? null : null,
          baselineRevision: gate.scope === "new_code" ? previous?.revisionSha ?? null : null,
          targetRevision: project.commitHash },
        update: { status: evaluation.status, detailsJson: JSON.stringify(evaluation.details) },
      });
    }
    const codeFiles = visibleFiles.filter((f) => /\.(ts|tsx|js|jsx|py|java|go|rb|php|cs|rs)$/i.test(f.path));
    const completed = await prisma.healthScan.update({ where: { id: scan.id }, data: {
      status: "completed", stage: "completed", activeKey: null, completedAt: new Date(), durationMs: Date.now() - started,
      overallScore: result.overallScore, completeness: result.completeness, partial,
      scannedFiles: files.length, totalFiles, truncatedJson: JSON.stringify(truncated),
      sourceCoverage: codeFiles.length ? Math.round((codeFiles.filter((f) => f.analysisStatus === "parsed").length / codeFiles.length) * 100) : 0,
      scoresJson: JSON.stringify(result.scores),
      summaryJson: JSON.stringify({ ...result.summary, newFindings, resolvedFindings, configErrors: config.errors, coverage: coverageRow ? { lineCoverage: coverageRow.lineCoverage, branchCoverage: coverageRow.branchCoverage, format: coverageRow.format, revisionSha: coverageRow.revisionSha } : null }),
    } });
    if (project.workspaceId) await confirmUsage(usageKey); // accounting errors surface; retry is idempotent
    return completed;
  } catch (err) {
    if (project.workspaceId) await releaseUsage(usageKey).catch(() => null); // failed scan never charged
    await prisma.healthScan.update({ where: { id: scan.id }, data: { status: "failed", stage: "failed", activeKey: null, errorMessage: err instanceof Error ? err.message : "Scan failed", completedAt: new Date() } }).catch(() => null);
    throw err;
  }
}
