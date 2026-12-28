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
    expect(result.limitations).toContain("Non-TypeScript/JavaScript files are counted as file changes but do not receive TypeScript AST symbol diffs.");
  });
});
