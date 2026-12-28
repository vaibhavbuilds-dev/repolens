import { describe, expect, it } from "vitest";
import { analyzePullRequestImpact } from "@/lib/prImpact/analyze";
import type { PRDependencyInput, PRFileInput } from "@/lib/prImpact/types";

describe("PR impact analysis", () => {
  it("detects added, removed, and modified TypeScript symbols from AST snapshots", () => {
    const files: PRFileInput[] = [{
      path: "src/service.ts", status: "modified", additions: 3, deletions: 2,
      baseContent: [
        "export function keep() { return 1; }",
        "export function removeMe() { return 2; }",
        "export const oldValue = 3;",
      ].join("\n"),
      headContent: [
        "export function keep() { return 10; }",
        "export const newValue = 4;",
      ].join("\n"),
    }];
    const result = analyzePullRequestImpact(files, []);
    expect(result.fileChanges[0].symbolChanges.map((item) => [item.name, item.kind])).toEqual([
      ["keep", "modified"], ["removeMe", "removed"], ["oldValue", "removed"], ["newValue", "added"],
    ]);
    expect(result.summary.changedSymbols).toBe(4);
    expect(result.findings.some((item) => item.symbolName === "removeMe" && item.severity !== "info")).toBe(true);
  });

  it("traverses reverse dependency edges and discovers associated tests", () => {
    const files: PRFileInput[] = [{
      path: "src/core.ts", status: "modified", additions: 1, deletions: 1,
      baseContent: "export function core() { return 1; }",
      headContent: "export function core() { return 2; }",
    }];
    const dependencies: PRDependencyInput[] = [
      { sourcePath: "src/service.ts", targetPath: "src/core.ts", kind: "import", evidence: "imports core", confidence: "verified" },
      { sourcePath: "src/api.ts", targetPath: "src/service.ts", kind: "import", evidence: "imports service", confidence: "inferred" },
      { sourcePath: "tests/core.test.ts", targetPath: "src/core.ts", kind: "test_for", evidence: "test imports core", confidence: "verified" },
    ];
    const result = analyzePullRequestImpact(files, dependencies);
    expect(result.paths.map((item) => item.impactedPath)).toEqual(["src/service.ts", "src/api.ts"]);
    expect(result.tests.map((item) => item.path)).toEqual(["tests/core.test.ts"]);
    expect(result.paths[1].depth).toBe(2);
    expect(result.paths[1].confidence).toBe("inferred");
  });

  it("reports uncertainty instead of inventing AST evidence for unsupported files", () => {
    const result = analyzePullRequestImpact([{
      path: "src/data.py", status: "modified", additions: 2, deletions: 1,
      baseContent: "def old(): return 1",
      headContent: "def newer(): return 2",
    }], []);
    expect(result.fileChanges[0].symbolChanges).toEqual([]);
    expect(result.limitations.some((item) => item.includes("src/data.py") && item.includes("file level only"))).toBe(true);
  });

  it("names the exact files and reason when a snapshot could not be read", () => {
    const result = analyzePullRequestImpact([{
      path: "lib/adapters/http.js", status: "modified", additions: 3, deletions: 1,
      baseContent: null, headContent: "export function send() {}",
      baseSnapshotNote: "not found at that commit",
    }], []);
    const note = result.limitations.find((item) => item.includes("lib/adapters/http.js"));
    expect(note).toContain("not found at that commit");
    expect(result.limitations.some((item) => item.includes("snapshots are unavailable"))).toBe(false);
  });
});

describe("PR impact blast radius and architecture findings", () => {
  it("builds graph nodes/edges and an entry-reached execution path", () => {
    const result = analyzePullRequestImpact(
      [{
        path: "src/core.ts", status: "modified", additions: 1, deletions: 1,
        baseContent: "export function core() { return 1; }",
        headContent: "export function core() { return 2; }",
      }],
      [
        { sourcePath: "src/service.ts", targetPath: "src/core.ts", kind: "import", evidence: "service imports core", line: 3, confidence: "verified" },
        { sourcePath: "src/routes/login.ts", targetPath: "src/service.ts", kind: "import", evidence: "route imports service", line: 1, confidence: "inferred" },
      ],
    );
    expect(result.graph.nodes.some((n) => n.kind === "changed_symbol" && n.label === "core")).toBe(true);
    expect(result.graph.edges.some((e) => e.confidence === "inferred")).toBe(true);
    const exec = result.executionPaths.find((p) => p.steps[0] === "src/routes/login.ts");
    expect(exec?.complete).toBe(true);
    expect(exec?.steps).toEqual(["src/routes/login.ts", "src/service.ts", "src/core.ts"]);
    expect(result.summary.directImpactedFiles).toBe(1);
    expect(result.summary.transitiveImpactedFiles).toBe(1);
  });

  it("classifies schema/config/manifest/docs and raises rule-based findings", () => {
    const result = analyzePullRequestImpact(
      [
        { path: "prisma/schema.prisma", status: "modified", additions: 5, deletions: 1 },
        { path: "package.json", status: "modified", additions: 2, deletions: 2 },
        { path: "README.md", status: "modified", additions: 10, deletions: 0 },
      ],
      [],
    );
    expect(result.fileChanges.map((f) => f.category)).toEqual(["database_schema", "dependency_manifest", "documentation"]);
    expect(result.findings.some((f) => f.category === "database")).toBe(true);
    expect(result.findings.some((f) => f.category === "dependency")).toBe(true);
    expect(result.riskFactors.length).toBeGreaterThan(0);
    expect(result.explanation).toContain("no AI provider was used");
  });

  it("detects a circular dependency involving a changed file", () => {
    const result = analyzePullRequestImpact(
      [{
        path: "src/a.ts", status: "modified", additions: 1, deletions: 1,
        baseContent: "export const a = 1;", headContent: "export const a = 2;",
      }],
      [
        { sourcePath: "src/a.ts", targetPath: "src/b.ts", kind: "import", evidence: "a imports b", confidence: "verified" },
        { sourcePath: "src/b.ts", targetPath: "src/a.ts", kind: "import", evidence: "b imports a", confidence: "verified" },
      ],
    );
    expect(result.findings.some((f) => f.category === "architecture")).toBe(true);
  });

  it("labels test relevance and never claims execution", () => {
    const result = analyzePullRequestImpact(
      [{
        path: "src/core.ts", status: "modified", additions: 1, deletions: 1,
        baseContent: "export function core() { return 1; }",
        headContent: "export function core() { return 2; }",
      }],
      [{ sourcePath: "tests/core.test.ts", targetPath: "src/core.ts", kind: "test_for", evidence: "test imports core", confidence: "verified" }],
    );
    expect(result.tests[0].relevance).toBe("directly_related");
    expect(result.graph.nodes.some((n) => n.kind === "test" && n.detail.includes("not executed"))).toBe(true);
  });
});
