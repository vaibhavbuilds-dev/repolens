import type { ParsedSymbol } from "../types";

export type PRFileStatus = "added" | "modified" | "removed" | "renamed";
export type PRSymbolChangeKind = "added" | "removed" | "modified";
export type PRConfidence = "verified" | "inferred" | "possible" | "unresolved";
export type PRSeverity = "critical" | "high" | "medium" | "low" | "info";
export type PRFileCategory =
  | "source" | "test" | "config" | "database_schema" | "migration"
  | "dependency_manifest" | "documentation" | "generated" | "unknown";
export type PRFindingCategory =
  | "symbol_change" | "public_interface" | "api_contract" | "database"
  | "configuration" | "dependency" | "architecture" | "test_coverage" | "limitation";
export type PRTestRelevance = "directly_related" | "indirectly_related" | "potentially_relevant";

export interface PRFileInput {
  path: string;
  previousPath?: string | null;
  status: PRFileStatus;
  additions: number;
  deletions: number;
  baseContent?: string | null;
  headContent?: string | null;
  /** Plain-language reason a snapshot could not be read, when known. */
  baseSnapshotNote?: string | null;
  headSnapshotNote?: string | null;
  patch?: string | null;
}

export interface PRDependencyInput {
  sourcePath: string;
  targetPath: string | null;
  kind: string;
  evidence: string;
  line?: number | null;
  confidence: string;
  symbolNames?: string[];
}

export interface PRSymbolChange {
  kind: PRSymbolChangeKind;
  name: string;
  symbolKind: ParsedSymbol["kind"];
  parentName?: string;
  exported: boolean;
  baseLines?: { start: number; end: number };
  headLines?: { start: number; end: number };
  evidence: string;
}

export interface PRImpactPath {
  changedPath: string;
  impactedPath: string;
  depth: number;
  relation: "direct_dependent" | "transitive_dependent";
  confidence: PRConfidence;
  evidence: string[];
  /** Ordered dependency chain from the changed file to the impacted file. */
  chain: string[];
  /** Kind of the final dependency edge into the impacted file (import, api_call, ...). */
  edgeKind: string;
  /** Source line of the final dependency edge, when the index recorded one. */
  edgeLine?: number | null;
}

export interface PRImpactFinding {
  findingKey: string;
  category: PRFindingCategory;
  severity: PRSeverity;
  riskScore: number;
  confidence: PRConfidence;
  title: string;
  summary: string;
  filePath: string;
  symbolName?: string;
  startLine?: number;
  endLine?: number;
  evidence: string[];
  suggestedInvestigation: string;
}

export interface PRGraphNode {
  id: string;
  label: string;
  path: string;
  kind: "changed_file" | "changed_symbol" | "impacted_file" | "test";
  depth: number;
  confidence: PRConfidence;
  detail: string;
}

export interface PRGraphEdge {
  id: string;
  source: string;
  target: string;
  relation: string;
  confidence: PRConfidence;
  evidence: string[];
  line?: number | null;
}

export interface PRExecutionPath {
  id: string;
  /** Ordered from the outermost dependent (entry side) to the changed file. */
  steps: string[];
  changedPath: string;
  confidence: PRConfidence;
  evidence: string[];
  /** True only when the outermost step looks like a route/entry/controller. */
  complete: boolean;
  note: string;
}

export interface PRImpactResult {
  summary: {
    changedFiles: number;
    addedFiles: number;
    modifiedFiles: number;
    removedFiles: number;
    changedSymbols: number;
    impactedFiles: number;
    directImpactedFiles: number;
    transitiveImpactedFiles: number;
    impactedTests: number;
    findingsBySeverity: Record<PRSeverity, number>;
    riskScore: number;
    impactLevel: "low" | "moderate" | "high" | "critical" | "insufficient_evidence";
    completeness: "complete" | "partial";
  };
  fileChanges: Array<PRFileInput & { category: PRFileCategory; symbolChanges: PRSymbolChange[] }>;
  paths: PRImpactPath[];
  tests: Array<{
    path: string; changedPath: string; depth: number;
    relevance: PRTestRelevance; confidence: PRConfidence; evidence: string[];
  }>;
  findings: PRImpactFinding[];
  graph: { nodes: PRGraphNode[]; edges: PRGraphEdge[] };
  executionPaths: PRExecutionPath[];
  riskFactors: string[];
  /** Deterministic, evidence-only explanation. No AI provider is involved. */
  explanation: string;
  limitations: string[];
}
