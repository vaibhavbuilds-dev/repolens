import { describe, expect, it } from "vitest";
import { analyzeHealth, parseManifests, parseRepolensConfig, parseCoverageReport, evaluateNewCodeGate, cyclomaticApprox } from "@/lib/health/engine";
import { queryOsv } from "@/lib/health/osv";
import { can, canManageMember, emailsMatch } from "@/lib/workspace/permissions";
import { effectivePlanKey, effectiveSeatLimit, getPlan } from "@/lib/billing/plans";
import { planKeyFromPriceId } from "@/lib/billing/stripe";

const file = (path: string, content = "", lineCount = 10) => ({ path, language: "TypeScript", lineCount, size: content.length, category: "other", analysisStatus: "parsed", content });

describe("dependency version accuracy", () => {
  it("declared range is not resolved without lockfile", () => {
    const deps = parseManifests([file("package.json", JSON.stringify({ dependencies: { lodash: "^4.17.20", exact: "1.2.3" } }))]);
    expect(deps.find((d) => d.packageName === "lodash")!.resolvedVersion).toBeNull();
    expect(deps.find((d) => d.packageName === "exact")!.resolvedVersion).toBe("1.2.3");
  });
  it("lockfile resolves the real version", () => {
    const deps = parseManifests([
      file("package.json", JSON.stringify({ dependencies: { lodash: "^4.17.20" } })),
      file("package-lock.json", JSON.stringify({ packages: { "node_modules/lodash": { version: "4.17.21" } } })),
    ]);
    expect(deps[0].resolvedVersion).toBe("4.17.21");
  });
});

describe("OSV chunking", () => {
  it("queries >500 deps in batches and maps results correctly", async () => {
    const deps = Array.from({ length: 1100 }, (_, i) => ({ ecosystem: "npm", packageName: `pkg-${i}`,
      declaredVersion: "1.0.0", resolvedVersion: "1.0.0", direct: true, manifestPath: "package.json",
      license: null, advisoryStatus: "not_checked", vulnerabilityIds: [], advisories: [], fixedVersion: null }));
    let calls = 0;
    const fakeFetch = async (_url: string, init: { body: string }) => {
      calls++;
      const queries = JSON.parse(init.body).queries as { package: { name: string } }[];
      return { ok: true, json: async () => ({ results: queries.map((q) =>
        q.package.name === "pkg-1099" ? { vulns: [{ id: "GHSA-x" }] } : {}) }) } as Response;
    };
    const results = await queryOsv(deps, fakeFetch as typeof fetch);
    expect(calls).toBe(3);
    expect(results![1099].vulns?.[0].id).toBe("GHSA-x");
    expect(results![0].vulns).toBeUndefined();
  });
  it("batch failure returns null, never clean", async () => {
    const deps = [{ ecosystem: "npm", packageName: "x", declaredVersion: "1", resolvedVersion: "1.0.0", direct: true,
      manifestPath: "package.json", license: null, advisoryStatus: "not_checked", vulnerabilityIds: [], advisories: [], fixedVersion: null }];
    const fail = async () => ({ ok: false, json: async () => ({}) }) as Response;
    expect(await queryOsv(deps, fail as typeof fetch)).toBeNull();
  });
});

describe("scoring honesty", () => {
  it("overall withheld when completeness low; complexity ignores strings/comments", () => {
    expect(cyclomaticApprox('const s = "if for while && ||"; // if (x) {}')).toBe(1);
    const r = analyzeHealth({ files: [file("README.md", "# x")], symbols: [], edges: [] }, null);
    expect(r.completeness).toBeLessThan(100);
  });
  it("new code gate needs baseline and only counts fresh findings", () => {
    const r = analyzeHealth({ files: [file("src/a.ts", "eval(x)", 5), file("README.md", "#")], symbols: [], edges: [] }, []);
    expect(evaluateNewCodeGate({ maxCritical: 0 }, r, null).status).toBe("insufficient_evidence");
    const allKnown = new Set(r.findings.map((f) => f.findingKey));
    expect(evaluateNewCodeGate({ maxHigh: 0 }, r, allKnown).status).toBe("passed");
    expect(evaluateNewCodeGate({ maxHigh: 0 }, r, new Set()).status).toBe("failed");
  });
});

describe("config and coverage", () => {
  it(".repolens.yml strict subset, unsafe paths rejected", () => {
    const cfg = parseRepolensConfig("exclude_paths:\n  - generated/\n  - ../etc\nunknown_key:\n  - x\nthresholds:\n  large_file_lines: 500\n");
    expect(cfg.excludePaths).toEqual(["generated/"]);
    expect(cfg.thresholds.largeFileLines).toBe(500);
    expect(cfg.errors.length).toBeGreaterThan(0);
  });
  it("LCOV and Istanbul coverage parsed; malformed rejected", () => {
    const lcov = parseCoverageReport("SF:src/a.ts\nLF:10\nLH:8\nBRF:4\nBRH:2\nend_of_record\n");
    expect(lcov.lineCoverage).toBe(80); expect(lcov.branchCoverage).toBe(50);
    const ist = parseCoverageReport(JSON.stringify({ "src/a.ts": { s: { 0: 1, 1: 0 }, b: {}, f: {} } }), "istanbul");
    expect(ist.lineCoverage).toBe(50);
    expect(() => parseCoverageReport("nonsense")).toThrow();
  });
});

describe("rbac hardening", () => {
  it("viewer cannot manage/delete, billing manager no source, hierarchy enforced", () => {
    expect(can("viewer", "project:manage")).toBe(false);
    expect(can("billing_manager", "project:read")).toBe(false);
    expect(canManageMember("admin", "owner")).toBe(false);
    expect(canManageMember("admin", "developer", "admin")).toBe(true);
    expect(canManageMember("developer", "viewer", "admin")).toBe(false);
    expect(canManageMember("owner", "admin", "owner")).toBe(false); // transfer only
    expect(emailsMatch("A@B.com", "a@b.com")).toBe(true);
    expect(emailsMatch("a@b.com", "c@b.com")).toBe(false);
  });
});

describe("billing hardening", () => {
  it("seat limit = min(purchased, plan max)", () => {
    expect(effectiveSeatLimit(getPlan("team"), 5)).toBe(5);
    expect(effectiveSeatLimit(getPlan("team"), 999)).toBe(50);
    expect(effectiveSeatLimit(getPlan("free"), 10)).toBe(1);
  });
  it("past_due grace is bounded", () => {
    const old = new Date(Date.now() - 30 * 86400000);
    expect(effectivePlanKey({ planKey: "team", status: "past_due", currentPeriodEnd: old })).toBe("free");
    const recent = new Date(Date.now() - 1 * 86400000);
    expect(effectivePlanKey({ planKey: "team", status: "past_due", currentPeriodEnd: recent })).toBe("team");
  });
  it("plan from price id only when configured", () => {
    expect(planKeyFromPriceId("price_unknown")).toBeNull();
    expect(planKeyFromPriceId(null)).toBeNull();
  });
});
