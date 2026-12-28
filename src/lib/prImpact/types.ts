import type { ParsedSymbol } from "../types";

export type PRFileStatus = "added" | "modified" | "removed" | "renamed";
export type PRSymbolChangeKind = "added" | "removed" | "modified";
export type PRConfidence = "verified" | "inferred" | "possible" | "unresolved";
export type PRSeverity = "critical" | "high" | "medium" | "low" | "info";

export interface PRFileInput {
  path: string;
  previousPath?: string | null;
  status: PRFileStatus;
  additions: number;
  deletions: number;
  baseContent?: string | null;
  headContent?: string | null;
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
}

export interface PRImpactFinding {
  findingKey: string;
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
}

export interface PRImpactResult {
  summary: {
    changedFiles: number;
    addedFiles: number;
    modifiedFiles: number;
    removedFiles: number;
    changedSymbols: number;
    impactedFiles: number;
    impactedTests: number;
    findingsBySeverity: Record<PRSeverity, number>;
    riskScore: number;
  };
  fileChanges: Array<PRFileInput & { symbolChanges: PRSymbolChange[] }>;
  paths: PRImpactPath[];
  tests: Array<{ path: string; changedPath: string; depth: number; confidence: PRConfidence; evidence: string[] }>;
  findings: PRImpactFinding[];
  limitations: string[];
}
