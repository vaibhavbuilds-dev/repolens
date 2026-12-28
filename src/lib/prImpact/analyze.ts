import { createHash } from "node:crypto";
import { parseTypeScriptFile } from "../analysis/parsers/tsParser";
import type { ParsedSymbol } from "../types";
import type {
  PRConfidence,
  PRDependencyInput,
  PRFileInput,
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
  return {
    findingKey: fingerprint([filePath, symbol.name, symbol.kind, symbol.parentName ?? ""].join("|")),
    severity: riskSeverity, riskScore: score, confidence: edgeConfidence,
    title: `${riskSeverity.toUpperCase()}: ${symbol.name} ${symbol.kind}`,
    summary, filePath, symbolName: symbol.name,
    startLine: symbol.headLines?.start ?? symbol.baseLines?.start,
    endLine: symbol.headLines?.end ?? symbol.baseLines?.end,
    evidence,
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
    const queue: Array<{ path: string; depth: number; evidence: string[]; confidence: PRConfidence }> = [
      { path: file.path, depth: 0, evidence: [], confidence: "verified" },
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
        if (isTest) {
          tests.push({ path: edge.sourcePath, changedPath: file.path, depth: nextDepth, confidence: nextConfidence, evidence });
          continue;
        }
        impacted.add(edge.sourcePath);
        paths.push({
          changedPath: file.path, impactedPath: edge.sourcePath, depth: nextDepth,
          relation: nextDepth === 1 ? "direct_dependent" : "transitive_dependent",
          confidence: nextConfidence, evidence,
        });
        queue.push({ path: edge.sourcePath, depth: nextDepth, evidence, confidence: nextConfidence });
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

  const limitations: string[] = [];
  if (files.some((file) => !isSupportedAstPath(file.path))) limitations.push("Non-TypeScript/JavaScript files are counted as file changes but do not receive TypeScript AST symbol diffs.");
  if (files.some((file) => isSupportedAstPath(file.path) && file.status !== "added" && !file.baseContent)) limitations.push("One or more base TypeScript/JavaScript snapshots are unavailable; symbol removals and modifications may be incomplete.");
  if (files.some((file) => isSupportedAstPath(file.path) && file.status !== "removed" && !file.headContent)) limitations.push("One or more head TypeScript/JavaScript snapshots are unavailable; symbol additions and modifications may be incomplete.");
  if (dependencies.some((edge) => edge.targetPath === null)) limitations.push("External dependency edges are not traversed as repository impact paths.");
  if (paths.length >= 1000) limitations.push("Impact traversal was capped at 1,000 paths to bound analysis cost.");

  return {
    summary: {
      changedFiles: files.length, addedFiles, modifiedFiles, removedFiles, changedSymbols,
      impactedFiles: uniqueImpacted.size, impactedTests: uniqueTests.size,
      findingsBySeverity, riskScore,
    },
    fileChanges, paths, tests, findings, limitations,
  };
}
