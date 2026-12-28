import { createHash } from "node:crypto";
import { parseTypeScriptFile } from "../analysis/parsers/tsParser";
import type { ParsedSymbol } from "../types";
import type {
  PRConfidence,
  PRDependencyInput,
  PRExecutionPath,
  PRFileCategory,
  PRFileInput,
  PRFindingCategory,
  PRGraphEdge,
  PRGraphNode,
  PRImpactFinding,
  PRImpactPath,
  PRImpactResult,
  PRSeverity,
  PRSymbolChange,
} from "./types";

const EMPTY_SEVERITIES: Record<PRSeverity, number> = {
  critical: 0, high: 0, medium: 0, low: 0, info: 0,
};

function symbolKey(symbol: ParsedSymbol): string {
  return [symbol.kind, symbol.parentName ?? "", symbol.name].join("::");
}

function symbolBody(source: string, symbol: ParsedSymbol): string {
  return source.split(/\r?\n/).slice(symbol.startLine - 1, symbol.endLine).join("\n").trim();
}

function fingerprint(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function isSupportedAstPath(path: string): boolean {
  return /\.(ts|tsx|js|jsx|mts|cts|mjs|cjs)$/i.test(path);
}

export function classifyPRFile(path: string): PRFileCategory {
  const lower = path.toLowerCase();
  if (/(^|\/)(__tests__|tests?|spec)\//.test(lower) || /\.(test|spec)\.[cm]?[jt]sx?$/.test(lower)) return "test";
  if (/prisma\/schema\.prisma$/.test(lower) || /\.sql$/.test(lower) && /schema/.test(lower)) return "database_schema";
  if (/(^|\/)(migrations?|db\/migrate)\//.test(lower)) return "migration";
  if (/(^|\/)(package\.json|package-lock\.json|yarn\.lock|pnpm-lock\.yaml|requirements\.txt|pyproject\.toml|go\.mod|cargo\.toml|gemfile)$/.test(lower)) return "dependency_manifest";
  if (/\.(md|mdx|rst|txt)$/.test(lower) || /(^|\/)docs?\//.test(lower)) return "documentation";
  if (/(^|\/)(dist|build|\.next|generated|__generated__)\//.test(lower) || /\.min\.[jt]s$/.test(lower)) return "generated";
  if (/\.(json|ya?ml|toml|ini|env|config\.[cm]?[jt]s)$/.test(lower) || /(^|\/)\.env/.test(lower) || /config/.test(lower.split("/").pop() ?? "")) return "config";
  if (isSupportedAstPath(path) || /\.(py|java|go|rb|php|cs|cpp|c|rs)$/.test(lower)) return "source";
  return "unknown";
}

function isEntryLike(path: string): boolean {
  return /(^|\/)(routes?|controllers?|api|pages|app)\//i.test(path) ||
    /(route|controller|handler|main|index|server|app)\.[cm]?[jt]sx?$/i.test(path);
}

function getSymbols(path: string, content: string | null | undefined): ParsedSymbol[] {
  if (!content || !isSupportedAstPath(path)) return [];
  return parseTypeScriptFile(path, content).symbols;
}

function diffSymbols(file: PRFileInput): PRSymbolChange[] {
  const before = getSymbols(file.previousPath || file.path, file.baseContent);
  const after = getSymbols(file.path, file.headContent);
  const beforeByKey = new Map(before.map((symbol) => [symbolKey(symbol), symbol]));
  const afterByKey = new Map(after.map((symbol) => [symbolKey(symbol), symbol]));
  const changes: PRSymbolChange[] = [];

  for (const [key, oldSymbol] of beforeByKey) {
    const next = afterByKey.get(key);
    if (!next) {
      changes.push({
        kind: "removed", name: oldSymbol.name, symbolKind: oldSymbol.kind,
        parentName: oldSymbol.parentName, exported: oldSymbol.exported,
        baseLines: { start: oldSymbol.startLine, end: oldSymbol.endLine },
        evidence: `Symbol ${oldSymbol.name} is present in the base AST but absent from the head AST.`,
      });
      continue;
    }
    const oldBody = symbolBody(file.baseContent ?? "", oldSymbol);
    const newBody = symbolBody(file.headContent ?? "", next);
    if (fingerprint(oldBody) !== fingerprint(newBody)) {
      changes.push({
        kind: "modified", name: next.name, symbolKind: next.kind,
        parentName: next.parentName, exported: oldSymbol.exported || next.exported,
        baseLines: { start: oldSymbol.startLine, end: oldSymbol.endLine },
        headLines: { start: next.startLine, end: next.endLine },
        evidence: `AST symbol body changed between base lines ${oldSymbol.startLine}-${oldSymbol.endLine} and head lines ${next.startLine}-${next.endLine}.`,
      });
    }
  }

  for (const [key, next] of afterByKey) {
    if (beforeByKey.has(key)) continue;
    changes.push({
      kind: "added", name: next.name, symbolKind: next.kind,
      parentName: next.parentName, exported: next.exported,
      headLines: { start: next.startLine, end: next.endLine },
      evidence: `Symbol ${next.name} is present in the head AST but absent from the base AST.`,
    });
  }
  return changes;
}

function confidence(value: string): PRConfidence {
  if (value === "verified" || value === "inferred" || value === "possible" || value === "unresolved") return value;
  return "unresolved";
}

function severity(score: number): PRSeverity {
  if (score >= 85) return "critical";
  if (score >= 65) return "high";
  if (score >= 40) return "medium";
  if (score >= 20) return "low";
  return "info";
}

function finding(
  filePath: string,
  symbol: PRSymbolChange,
  impactedCount: number,
  edgeConfidence: PRConfidence,
): PRImpactFinding {
  let score = symbol.kind === "removed" ? 45 : symbol.kind === "modified" ? 25 : 12;
  if (symbol.exported) score += 20;
  score += Math.min(impactedCount * 5, 25);
  if (symbol.symbolKind === "endpoint") score += 15;
  if (symbol.symbolKind === "interface" || symbol.symbolKind === "type") score += 10;
  score = Math.min(score, 100);
  const riskSeverity = severity(score);
  const summary = symbol.kind === "removed"
    ? `The ${symbol.exported ? "exported " : ""}${symbol.symbolKind} ${symbol.name} was removed.`
    : symbol.kind === "modified"
      ? `The ${symbol.exported ? "exported " : ""}${symbol.symbolKind} ${symbol.name} changed.`
      : `The ${symbol.exported ? "exported " : ""}${symbol.symbolKind} ${symbol.name} was added.`;
  const evidence = [symbol.evidence, `Static dependency traversal found ${impactedCount} downstream file(s).`];
  const category: PRFindingCategory = symbol.symbolKind === "endpoint"
    ? "api_contract"
    : symbol.exported && symbol.kind !== "added" ? "public_interface" : "symbol_change";
  return {
    findingKey: fingerprint([filePath, symbol.name, symbol.kind, symbol.parentName ?? ""].join("|")),
    category,
    severity: riskSeverity, riskScore: score, confidence: edgeConfidence,
    title: `${riskSeverity.toUpperCase()}: ${symbol.name} ${symbol.kind}`,
    summary, filePath, symbolName: symbol.name,
    startLine: symbol.headLines?.start ?? symbol.baseLines?.start,
    endLine: symbol.headLines?.end ?? symbol.baseLines?.end,
    evidence,
    suggestedInvestigation: impactedCount > 0
      ? `Inspect the ${impactedCount} downstream file(s) in the blast radius and the relevant tests before merging.`
      : "No downstream dependents were found in the indexed graph; confirm no dynamic or external callers exist.",
  };
}

/**
 * Deterministic PR impact analysis. It only asserts relationships present in the
 * supplied indexed dependency graph and AST snapshots; unknown edges stay unknown.
 */
export function analyzePullRequestImpact(
  files: PRFileInput[],
  dependencies: PRDependencyInput[],
): PRImpactResult {
  const fileChanges = files.map((file) => ({
    ...file,
    category: classifyPRFile(file.path),
    symbolChanges: diffSymbols(file),
  }));

  const reverse = new Map<string, PRDependencyInput[]>();
  for (const edge of dependencies) {
    if (!edge.targetPath) continue;
    const list = reverse.get(edge.targetPath) ?? [];
    list.push(edge);
    reverse.set(edge.targetPath, list);
  }

  const paths: PRImpactPath[] = [];
  const tests: PRImpactResult["tests"] = [];
  const findings: PRImpactFinding[] = [];
  const impactedByChangedPath = new Map<string, Set<string>>();

  for (const file of fileChanges) {
    const visited = new Set<string>([file.path, ...(file.previousPath ? [file.previousPath] : [])]);
    const queue: Array<{ path: string; depth: number; evidence: string[]; confidence: PRConfidence; chain: string[] }> = [
      { path: file.path, depth: 0, evidence: [], confidence: "verified", chain: [file.path] },
    ];
    const impacted = new Set<string>();

    while (queue.length && paths.length < 1000) {
      const current = queue.shift()!;
      if (current.depth >= 5) continue;
      for (const edge of reverse.get(current.path) ?? []) {
        if (visited.has(edge.sourcePath)) continue;
        visited.add(edge.sourcePath);
        const nextDepth = current.depth + 1;
        const nextConfidence = confidence(edge.confidence);
        const evidence = [...current.evidence, edge.evidence];
        const isTest = /(^|\/)(__tests__|tests?|test)\//i.test(edge.sourcePath) ||
          /\.(test|spec)\.[cm]?[jt]sx?$/i.test(edge.sourcePath) ||
          edge.kind === "test_for";
        const chain = [...current.chain, edge.sourcePath];
        if (isTest) {
          tests.push({
            path: edge.sourcePath, changedPath: file.path, depth: nextDepth,
            relevance: nextDepth === 1 ? "directly_related" : nextConfidence === "verified" ? "indirectly_related" : "potentially_relevant",
            confidence: nextConfidence, evidence,
          });
          continue;
        }
        impacted.add(edge.sourcePath);
        paths.push({
          changedPath: file.path, impactedPath: edge.sourcePath, depth: nextDepth,
          relation: nextDepth === 1 ? "direct_dependent" : "transitive_dependent",
          confidence: nextConfidence, evidence, chain,
          edgeKind: edge.kind, edgeLine: edge.line ?? null,
        });
        queue.push({ path: edge.sourcePath, depth: nextDepth, evidence, confidence: nextConfidence, chain });
      }
    }
    impactedByChangedPath.set(file.path, impacted);
    for (const symbol of file.symbolChanges) {
      findings.push(finding(file.path, symbol, impacted.size, paths.some((p) => p.changedPath === file.path && p.confidence !== "verified") ? "inferred" : "verified"));
    }
  }

  const findingsBySeverity = { ...EMPTY_SEVERITIES };
  for (const item of findings) findingsBySeverity[item.severity]++;
  const changedSymbols = fileChanges.reduce((sum, file) => sum + file.symbolChanges.length, 0);
  const addedFiles = files.filter((file) => file.status === "added").length;
  const removedFiles = files.filter((file) => file.status === "removed").length;
  const modifiedFiles = files.filter((file) => file.status === "modified" || file.status === "renamed").length;
  const uniqueImpacted = new Set(paths.map((path) => path.impactedPath));
  const uniqueTests = new Set(tests.map((test) => test.path));
  const riskScore = findings.length
    ? Math.round(findings.reduce((sum, item) => sum + item.riskScore, 0) / findings.length)
    : Math.min(100, addedFiles * 3 + removedFiles * 12 + modifiedFiles * 5);

  // --- Architecture / API / database / config findings (rule-based, evidence-backed) ---
  const categoryFinding = (
    file: (typeof fileChanges)[number], category: PRFindingCategory,
    score: number, title: string, summary: string, investigate: string,
  ) => {
    findings.push({
      findingKey: fingerprint([file.path, category].join("|")),
      category, severity: severity(score), riskScore: score, confidence: "verified",
      title, summary, filePath: file.path,
      evidence: [`Changed file ${file.path} is classified as ${file.category} (${file.status}, +${file.additions}/-${file.deletions}).`],
      suggestedInvestigation: investigate,
    });
  };
  for (const file of fileChanges) {
    if (file.category === "database_schema" || file.category === "migration") {
      categoryFinding(file, "database", 60, `Database ${file.category === "migration" ? "migration" : "schema"} changed`,
        `${file.path} changes the database ${file.category === "migration" ? "migration" : "schema"}. Static analysis cannot prove migration safety.`,
        "Review the migration against production data shape, backfill and rollback plan before merging.");
    } else if (file.category === "dependency_manifest") {
      categoryFinding(file, "dependency", 35, "Dependency manifest changed",
        `${file.path} changes declared dependencies.`,
        "Check added/removed/upgraded packages, lockfile consistency and licence/security advisories.");
    } else if (file.category === "config") {
      categoryFinding(file, "configuration", 40, "Configuration changed",
        `${file.path} is a configuration file; small changes here can affect every environment.`,
        "Confirm the new values are intended for all environments and no secret was committed.");
    }
  }
  // Circular dependency involving a changed file (bounded DFS on indexed graph).
  const forward = new Map<string, string[]>();
  for (const edge of dependencies) {
    if (!edge.targetPath) continue;
    forward.set(edge.sourcePath, [...(forward.get(edge.sourcePath) ?? []), edge.targetPath]);
  }
  for (const file of fileChanges) {
    const stack: Array<{ path: string; trail: string[] }> = [{ path: file.path, trail: [file.path] }];
    let cycle: string[] | null = null;
    let steps = 0;
    while (stack.length && !cycle && steps < 500) {
      const current = stack.pop()!;
      steps++;
      for (const next of forward.get(current.path) ?? []) {
        if (next === file.path && current.trail.length > 1) { cycle = [...current.trail, next]; break; }
        if (!current.trail.includes(next) && current.trail.length < 6) {
          stack.push({ path: next, trail: [...current.trail, next] });
        }
      }
    }
    if (cycle) {
      findings.push({
        findingKey: fingerprint([file.path, "architecture", "cycle"].join("|")),
        category: "architecture", severity: "medium", riskScore: 45, confidence: "verified",
        title: "Circular dependency involves changed file",
        summary: `${file.path} participates in a dependency cycle in the indexed graph.`,
        filePath: file.path,
        evidence: [`Cycle: ${cycle.join(" -> ")}`],
        suggestedInvestigation: "Check whether this change strengthens the cycle; consider extracting the shared dependency.",
      });
    }
  }
  // Test coverage gap: changed source symbols with no related test discovered.
  const changedSourceWithSymbols = fileChanges.filter((f) => f.category === "source" && f.symbolChanges.length > 0);
  if (changedSourceWithSymbols.length > 0 && tests.length === 0) {
    findings.push({
      findingKey: fingerprint(["test_coverage", ...changedSourceWithSymbols.map((f) => f.path)].join("|")),
      category: "test_coverage", severity: "low", riskScore: 25, confidence: "possible",
      title: "No related test identified",
      summary: "Changed source symbols were found, but no test relationship was discovered in the indexed graph. This does not prove no test exists.",
      filePath: changedSourceWithSymbols[0].path,
      evidence: changedSourceWithSymbols.map((f) => `${f.path}: ${f.symbolChanges.length} changed symbol(s).`),
      suggestedInvestigation: "Search for tests covering the changed symbols manually, or add one before merging.",
    });
  }

  // --- Blast-radius graph (bounded, progressive disclosure handled in UI) ---
  const graphNodes = new Map<string, PRGraphNode>();
  const graphEdges: PRGraphEdge[] = [];
  const addNode = (node: PRGraphNode) => { if (!graphNodes.has(node.id)) graphNodes.set(node.id, node); };
  for (const file of fileChanges.slice(0, 60)) {
    addNode({
      id: `file:${file.path}`, label: file.path.split("/").pop() ?? file.path, path: file.path,
      kind: "changed_file", depth: 0, confidence: "verified",
      detail: `${file.status} · ${file.category} · +${file.additions}/-${file.deletions}`,
    });
    for (const symbol of file.symbolChanges.slice(0, 20)) {
      const id = `symbol:${file.path}:${symbol.name}`;
      addNode({
        id, label: symbol.name, path: file.path, kind: "changed_symbol", depth: 0,
        confidence: "verified", detail: `${symbol.kind} ${symbol.symbolKind}${symbol.exported ? " (exported)" : ""} — ${symbol.evidence}`,
      });
      graphEdges.push({
        id: `edge:${id}`, source: `file:${file.path}`, target: id,
        relation: "contains_changed_symbol", confidence: "verified", evidence: [symbol.evidence],
        line: symbol.headLines?.start ?? symbol.baseLines?.start ?? null,
      });
    }
  }
  for (const path of paths.slice(0, 300)) {
    addNode({
      id: `file:${path.impactedPath}`, label: path.impactedPath.split("/").pop() ?? path.impactedPath,
      path: path.impactedPath, kind: "impacted_file", depth: path.depth, confidence: path.confidence,
      detail: `${path.relation.replace("_", " ")} of ${path.changedPath} (depth ${path.depth})`,
    });
    const via = path.chain.length > 1 ? path.chain[path.chain.length - 2] : path.changedPath;
    graphEdges.push({
      id: `edge:${path.impactedPath}->${via}:${path.changedPath}`,
      source: `file:${path.impactedPath}`, target: `file:${via}`,
      relation: path.edgeKind, confidence: path.confidence, evidence: path.evidence, line: path.edgeLine ?? null,
    });
  }
  for (const test of tests.slice(0, 100)) {
    addNode({
      id: `file:${test.path}`, label: test.path.split("/").pop() ?? test.path, path: test.path,
      kind: "test", depth: test.depth, confidence: test.confidence,
      detail: `${test.relevance.replace(/_/g, " ")} test for ${test.changedPath}. Discovered, not executed.`,
    });
    graphEdges.push({
      id: `edge:test:${test.path}->${test.changedPath}`,
      source: `file:${test.path}`, target: `file:${test.changedPath}`,
      relation: "tests", confidence: test.confidence, evidence: test.evidence,
    });
  }

  // --- Execution paths: dependency chains read entry-side first, honestly labelled ---
  const executionPaths: PRExecutionPath[] = paths
    .filter((path) => path.depth >= 1)
    .slice(0, 50)
    .map((path, index) => {
      const steps = [...path.chain].reverse();
      const complete = isEntryLike(steps[0]);
      return {
        id: `exec-${index}-${path.changedPath}-${path.impactedPath}`,
        steps, changedPath: path.changedPath, confidence: path.confidence,
        evidence: path.evidence, complete,
        note: complete
          ? "Outermost step looks like a route/entry/controller in the indexed graph."
          : "Partial path: no route/entry point was established for the outermost step; do not read this as a proven runtime flow.",
      };
    });

  const limitations: string[] = [];
  const nonAst = files.filter((file) => !isSupportedAstPath(file.path)).map((file) => file.path);
  if (nonAst.length) limitations.push(`Symbol-level diff is only available for TypeScript/JavaScript, so these changed files were checked at file level only: ${nonAst.join(", ")}.`);
  const missingBase = files.filter((file) => isSupportedAstPath(file.path) && file.status !== "added" && !file.baseContent);
  if (missingBase.length) limitations.push(`The earlier version could not be read for ${missingBase.map((f) => f.baseSnapshotNote ? `${f.path} (${f.baseSnapshotNote})` : f.path).join(", ")}, so removed or modified symbols in those files may be missed.`);
  const missingHead = files.filter((file) => isSupportedAstPath(file.path) && file.status !== "removed" && !file.headContent);
  if (missingHead.length) limitations.push(`The new version could not be read for ${missingHead.map((f) => f.headSnapshotNote ? `${f.path} (${f.headSnapshotNote})` : f.path).join(", ")}, so added or modified symbols in those files may be missed.`);
  if (dependencies.some((edge) => edge.targetPath === null)) limitations.push("Links to outside packages are not followed, because they are not part of this repository.");
  if (paths.length >= 1000) limitations.push("Impact traversal was capped at 1,000 paths to bound analysis cost.");
  limitations.push("Impact is traced on the project map built at import time. Brand-new connections added by this PR itself may not appear yet; re-import the repository to refresh the map.");
  limitations.push("Connections created at runtime (dynamic imports, reflection, dependency injection, string-based references) cannot be fully traced by reading code alone.");

  // Recompute severity counts including architecture/category findings.
  const finalSeverities = { ...EMPTY_SEVERITIES };
  for (const item of findings) finalSeverities[item.severity]++;
  const directImpacted = new Set(paths.filter((p) => p.depth === 1).map((p) => p.impactedPath));
  const transitiveImpacted = new Set(paths.filter((p) => p.depth > 1).map((p) => p.impactedPath));
  const finalRisk = findings.length
    ? Math.round(findings.reduce((sum, item) => sum + item.riskScore, 0) / findings.length)
    : riskScore;
  const riskFactors: string[] = [];
  if (findings.some((f) => f.category === "public_interface")) riskFactors.push("Exported/public symbol removed or modified.");
  if (findings.some((f) => f.category === "api_contract")) riskFactors.push("API endpoint symbol changed.");
  if (findings.some((f) => f.category === "database")) riskFactors.push("Database schema or migration changed.");
  if (findings.some((f) => f.category === "configuration")) riskFactors.push("Configuration file changed.");
  if (findings.some((f) => f.category === "dependency")) riskFactors.push("Dependency manifest changed.");
  if (findings.some((f) => f.category === "architecture")) riskFactors.push("Circular dependency involves a changed file.");
  if (uniqueImpacted.size > 0) riskFactors.push(`${uniqueImpacted.size} downstream file(s) depend on changed code in the indexed graph.`);
  if (changedSourceWithSymbols.length > 0 && tests.length === 0) riskFactors.push("No related test was identified (uncertainty, not proof of a defect).");
  if (limitations.length > 2) riskFactors.push("Analysis completeness is partial; see limitations.");
  const impactLevel = changedSymbols === 0 && uniqueImpacted.size === 0 && findings.length === 0
    ? "insufficient_evidence" as const
    : finalRisk >= 85 ? "critical" as const
    : finalRisk >= 65 ? "high" as const
    : finalRisk >= 40 ? "moderate" as const : "low" as const;
  const explanation =
    `This PR changes ${files.length} file(s) and ${changedSymbols} symbol(s). ` +
    `Static traversal of the indexed graph found ${uniqueImpacted.size} downstream file(s) ` +
    `(${directImpacted.size} direct, ${transitiveImpacted.size} transitive) and ${uniqueTests.size} related test(s). ` +
    (findings.length
      ? `Highest-priority finding: ${[...findings].sort((a, b) => b.riskScore - a.riskScore)[0].title}. `
      : "No findings were produced from the available evidence. ") +
    "Relationships are structural evidence, not proof of a regression. " +
    "This explanation is deterministic and generated only from the analysis evidence above; no AI provider was used.";

  return {
    summary: {
      changedFiles: files.length, addedFiles, modifiedFiles, removedFiles, changedSymbols,
      impactedFiles: uniqueImpacted.size,
      directImpactedFiles: directImpacted.size,
      transitiveImpactedFiles: transitiveImpacted.size,
      impactedTests: uniqueTests.size,
      findingsBySeverity: finalSeverities, riskScore: finalRisk,
      impactLevel,
      completeness: limitations.length > 2 ? "partial" : "complete",
    },
    fileChanges, paths, tests, findings,
    graph: { nodes: [...graphNodes.values()], edges: graphEdges },
    executionPaths, riskFactors, explanation, limitations,
  };
}
