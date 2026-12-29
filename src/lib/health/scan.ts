import { prisma } from "@/lib/db";
import { analyzeHealth, evaluateGate, DEFAULT_GATE, type GateConditions } from "./engine";
import { queryOsv } from "./osv";
import { parseManifests } from "./engine";
import { checkEntitlement, recordUsage } from "@/lib/billing/entitlements";

/** Run a health scan over the existing index. Idempotent per project+revision
 *  while running; history is never overwritten. Synchronous stages are real
 *  (no fabricated progress); scheduled/background execution is documented as
 *  not built — manual scan only. */
export async function runHealthScan(projectId: string, userId: string, scanType = "manual") {
  const project = await prisma.project.findFirst({ where: { id: projectId }, select: { id: true, workspaceId: true, commitHash: true, defaultBranch: true, docIssuesJson: true } });
  if (!project) throw new Error("PROJECT_NOT_FOUND");
  const idempotencyKey = `health:${projectId}:${project.commitHash ?? "unpinned"}:${scanType}:${new Date().toISOString().slice(0, 13)}`;
  const existing = await prisma.healthScan.findUnique({ where: { idempotencyKey } });
  if (existing && existing.status === "running") return existing;
  if (project.workspaceId) {
    const ent = await checkEntitlement(project.workspaceId, "health_scan");
    if (!ent.allowed) { const e = new Error(ent.reason) as Error & { code?: string }; e.code = "ENTITLEMENT_LIMIT"; throw e; }
  }
  const scan = existing ?? await prisma.healthScan.create({
    data: { projectId, revisionSha: project.commitHash, branch: project.defaultBranch, scanType, idempotencyKey, status: "running", stage: "loading_index" },
  });
  const started = Date.now();
  try {
    const [files, symbols, edges, ciAgg] = await Promise.all([
      prisma.repositoryFile.findMany({ where: { projectId }, take: 2000,
        select: { path: true, language: true, lineCount: true, size: true, category: true, analysisStatus: true, content: true, isSensitive: true } }),
      prisma.symbol.findMany({ where: { projectId }, take: 5000, select: { name: true, kind: true, startLine: true, endLine: true, exported: true, file: { select: { path: true } } } }),
      prisma.dependency.findMany({ where: { projectId }, take: 10000, select: { sourcePath: true, targetPath: true, targetExternal: true, kind: true, confidence: true } }),
      prisma.ciCheckRecord.groupBy({ by: ["conclusion"], where: { run: { projectId } }, _count: true }).catch(() => []),
    ]);
    await prisma.healthScan.update({ where: { id: scan.id }, data: { stage: "dependency_advisories" } });
    const depsPreview = parseManifests(files);
    const osv = await queryOsv(depsPreview);
    await prisma.healthScan.update({ where: { id: scan.id }, data: { stage: "analyzing" } });
    const ciTotal = (ciAgg as { _count: number }[]).reduce((a, r) => a + r._count, 0);
    const ciPassed = (ciAgg as { conclusion: string | null; _count: number }[]).filter((r) => r.conclusion === "success").reduce((a, r) => a + r._count, 0);
    const ciFailed = (ciAgg as { conclusion: string | null; _count: number }[]).filter((r) => r.conclusion === "failure").reduce((a, r) => a + r._count, 0);
    let docIssues: unknown[] = []; try { docIssues = JSON.parse(project.docIssuesJson || "[]"); } catch { docIssues = []; }
    const result = analyzeHealth({
      files, symbols: symbols.map((s) => ({ ...s, filePath: s.file.path })), edges,
      docIssues, ci: ciTotal ? { total: ciTotal, passed: ciPassed, failed: ciFailed } : null,
      revisionSha: project.commitHash,
    }, osv);
    // Previous scan finding keys for new/resolved comparison.
    const previous = await prisma.healthScan.findFirst({ where: { projectId, status: "completed", id: { not: scan.id } }, orderBy: { startedAt: "desc" }, select: { id: true } });
    let newFindings = result.findings.length, resolvedFindings = 0;
    if (previous) {
      const prevKeys = new Set((await prisma.healthFinding.findMany({ where: { scanId: previous.id }, select: { findingKey: true } })).map((f) => f.findingKey));
      const nowKeys = new Set(result.findings.map((f) => f.findingKey));
      newFindings = [...nowKeys].filter((k) => !prevKeys.has(k)).length;
      resolvedFindings = [...prevKeys].filter((k) => !nowKeys.has(k)).length;
    }
    await prisma.$transaction([
      prisma.healthMetric.createMany({ data: result.metrics.map((m) => ({ scanId: scan.id, ...m })) }),
      prisma.healthFinding.createMany({ data: result.findings.slice(0, 1000).map((f) => ({
        scanId: scan.id, findingKey: f.findingKey, category: f.category, severity: f.severity, confidence: f.confidence,
        title: f.title, description: f.description, impact: f.impact, filePath: f.filePath, symbolName: f.symbolName,
        startLine: f.startLine, endLine: f.endLine, evidenceJson: JSON.stringify(f.evidence), ruleId: f.ruleId,
        remediation: f.remediation, effortEstimate: f.effortEstimate })) }),
      prisma.healthDependency.createMany({ data: result.dependencies.slice(0, 1000).map((d) => ({
        scanId: scan.id, ecosystem: d.ecosystem, packageName: d.packageName, declaredVersion: d.declaredVersion,
        resolvedVersion: d.resolvedVersion, direct: d.direct, manifestPath: d.manifestPath, license: d.license,
        advisoryStatus: d.advisoryStatus, vulnerabilityIdsJson: JSON.stringify(d.vulnerabilityIds),
        advisoriesJson: JSON.stringify(d.advisories), fixedVersion: d.fixedVersion, lastCheckedAt: new Date() })) }),
    ]);
    // Quality gates: ensure a default gate exists, evaluate all enabled gates.
    let gates = await prisma.qualityGate.findMany({ where: { projectId, enabled: true } });
    if (!gates.length) gates = [await prisma.qualityGate.create({ data: { projectId, name: "Default quality gate", conditionsJson: JSON.stringify(DEFAULT_GATE) } })];
    for (const gate of gates) {
      let conditions: GateConditions = DEFAULT_GATE;
      try { conditions = JSON.parse(gate.conditionsJson); } catch { /* keep default */ }
      const evaluation = evaluateGate(conditions, result);
      await prisma.qualityGateEvaluation.upsert({
        where: { gateId_scanId: { gateId: gate.id, scanId: scan.id } },
        create: { gateId: gate.id, scanId: scan.id, status: evaluation.status, detailsJson: JSON.stringify(evaluation.details) },
        update: { status: evaluation.status, detailsJson: JSON.stringify(evaluation.details) },
      });
    }
    const completed = await prisma.healthScan.update({ where: { id: scan.id }, data: {
      status: "completed", stage: "completed", completedAt: new Date(), durationMs: Date.now() - started,
      overallScore: result.overallScore, completeness: result.completeness,
      sourceCoverage: files.length ? Math.round((files.filter((f) => f.analysisStatus === "parsed").length / files.length) * 100) : 0,
      scoresJson: JSON.stringify(result.scores),
      summaryJson: JSON.stringify({ ...result.summary, newFindings, resolvedFindings }),
    } });
    if (project.workspaceId) await recordUsage({ workspaceId: project.workspaceId, userId, projectId, usageType: "health_scan", idempotencyKey: `usage:${scan.id}` }).catch(() => null);
    return completed;
  } catch (err) {
    await prisma.healthScan.update({ where: { id: scan.id }, data: { status: "failed", stage: "failed", errorMessage: err instanceof Error ? err.message : "Scan failed", completedAt: new Date() } }).catch(() => null);
    throw err;
  }
}
