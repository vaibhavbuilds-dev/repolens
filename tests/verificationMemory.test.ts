import { describe, expect, it } from "vitest";
import { verifyChange } from "@/lib/verification/engine";
import { fetchSnapshot, fetchRevisionSnapshots, verifySnapshotHash, type SourceSnapshot } from "@/lib/verification/snapshots";
import { validateAiFindings } from "@/lib/verification/aiReview";
import { fetchCiChecks } from "@/lib/verification/ci";
import { rankMemories, canTransition } from "@/lib/engineeringMemory/search";

const BASE = "a".repeat(40);
const HEAD = "b".repeat(40);

function snap(path: string, kind: "base" | "head", content: string | null, status: SourceSnapshot["status"] = "retrieved"): SourceSnapshot {
  return {
    path, previousPath: null, kind, commitSha: kind === "base" ? BASE : HEAD,
    blobSha: null, content, contentHash: content ? "hash" : null,
    byteCount: content?.length ?? 0,
    language: path.endsWith(".py") ? "python" : path.endsWith(".java") ? "java" : "typescript",
    status, reason: null, retrievedAt: new Date().toISOString(),
  };
}

describe("P0 snapshot evidence", () => {
  it("never reports passed static review on empty/missing source", () => {
    const result = verifyChange({
      snapshots: [snap("src/a.ts", "base", null, "missing"), snap("src/a.ts", "head", null, "missing")],
      changedFiles: [{ path: "src/a.ts", status: "modified" }],
      tests: [], memories: [], baseSha: BASE, mergeBaseSha: BASE, headSha: HEAD,
    });
    expect(result.readiness).toBe("insufficient_evidence");
    expect(result.checks.find((c) => c.id === "static-review")?.status).toBe("not_run");
    expect(result.metrics.sourceCoveragePercent).toBe(0);
  });

  it("fetches exact SHA, hashes content, handles added/removed/renamed", async () => {
    const urls: string[] = [];
    const fetchFn = async (url: string) => {
      urls.push(url);
      return new Response(JSON.stringify({
        type: "file", size: 10, sha: "blob1", encoding: "base64",
        content: Buffer.from("export const a=1").toString("base64"),
      }), { status: 200, headers: { "content-type": "application/json" } });
    };
    const snapshots = await fetchRevisionSnapshots({
      owner: "o", repo: "r", mergeBaseSha: BASE, headSha: HEAD, fetchFn,
      files: [
        { path: "src/new.ts", status: "added" },
        { path: "src/old.ts", status: "removed" },
        { path: "src/renamed.ts", previousPath: "src/before.ts", status: "renamed" },
      ],
    });
    expect(urls.every((u) => u.includes(`ref=${BASE}`) || u.includes(`ref=${HEAD}`))).toBe(true);
    expect(urls.some((u) => u.includes("before.ts"))).toBe(true);
    expect(snapshots.find((s) => s.path === "src/new.ts" && s.kind === "base")?.status).toBe("not_applicable");
    expect(snapshots.find((s) => s.path === "src/old.ts" && s.kind === "head")?.status).toBe("not_applicable");
    const retrieved = snapshots.find((s) => s.status === "retrieved");
    expect(retrieved && verifySnapshotHash(retrieved)).toBe(true);
  });

  it("handles 404, rate limit, oversized, binary, timeout, wrong SHA", async () => {
    const mk = (status: number, body: unknown = {}) => async () =>
      new Response(JSON.stringify(body), { status, headers: { "x-ratelimit-remaining": "0" } });
    const args = { owner: "o", repo: "r", path: "src/a.ts", kind: "head" as const, commitSha: HEAD };
    expect((await fetchSnapshot({ ...args, fetchFn: mk(404) })).status).toBe("missing");
    expect((await fetchSnapshot({ ...args, fetchFn: mk(403) })).status).toBe("rate_limited");
    expect((await fetchSnapshot({ ...args, fetchFn: mk(200, { type: "file", size: 999_999, encoding: "base64", content: "" }) })).status).toBe("oversized");
    expect((await fetchSnapshot({ ...args, fetchFn: mk(200, { type: "file", size: 3, encoding: "base64", content: Buffer.from([1, 0, 2]).toString("base64") }) })).status).toBe("binary");
    const timeoutFn = async () => { throw Object.assign(new Error("t"), { name: "TimeoutError" }); };
    expect((await fetchSnapshot({ ...args, fetchFn: timeoutFn })).status).toBe("timeout");
    expect((await fetchSnapshot({ ...args, commitSha: "main", fetchFn: mk(200) })).status).toBe("error");
  });
});

describe("verification engine honesty", () => {
  it("marks unexecuted tests not_run and readiness insufficient without CI only as warning when source complete", () => {
    const result = verifyChange({
      snapshots: [snap("src/a.ts", "base", "export const a=1"), snap("src/a.ts", "head", "export const a=2")],
      changedFiles: [{ path: "src/a.ts", status: "modified" }],
      tests: [{ path: "tests/a.test.ts" }], memories: [],
      baseSha: BASE, mergeBaseSha: BASE, headSha: HEAD,
    });
    expect(result.checks.find((c) => c.id === "test-execution")?.status).toBe("not_run");
    expect(result.metrics.testsExecuted).toBe(0);
    expect(result.readiness).toBe("ready_with_warnings");
  });

  it("detects eval with line, removed export, python pickle, java exec", () => {
    const result = verifyChange({
      snapshots: [
        snap("src/a.ts", "base", "export function keep(){}\nexport function gone(){}"),
        snap("src/a.ts", "head", "export function keep(){}\nconst v = eval(input);"),
        snap("app.py", "base", "x=1"), snap("app.py", "head", "import pickle\ndata = pickle.loads(raw)"),
        snap("Main.java", "base", "class Main {}"), snap("Main.java", "head", "class Main { void f() throws Exception { Runtime.getRuntime().exec(cmd); } }"),
      ],
      changedFiles: [
        { path: "src/a.ts", status: "modified" },
        { path: "app.py", status: "modified" },
        { path: "Main.java", status: "modified" },
      ],
      tests: [{}], memories: [], baseSha: BASE, mergeBaseSha: BASE, headSha: HEAD,
      ciChecks: [{ name: "validate", status: "completed", conclusion: "success", commitSha: HEAD }],
    });
    expect(result.findings.some((f) => f.ruleKey === "security.eval" && f.startLine === 2)).toBe(true);
    expect(result.findings.some((f) => f.ruleKey === "api.removed-export" && f.symbolName === "gone")).toBe(true);
    expect(result.findings.some((f) => f.ruleKey === "python.pickle")).toBe(true);
    expect(result.findings.some((f) => f.ruleKey === "java.runtime-exec")).toBe(true);
    expect(result.metrics.ciPassed).toBe(1);
  });

  it("CI failure makes verification_failed; wrong-SHA CI ignored", () => {
    const base = {
      snapshots: [snap("src/a.ts", "base", "export const a=1"), snap("src/a.ts", "head", "export const a=2")],
      changedFiles: [{ path: "src/a.ts", status: "modified" }],
      tests: [{}], memories: [], baseSha: BASE, mergeBaseSha: BASE, headSha: HEAD,
    };
    expect(verifyChange({ ...base, ciChecks: [{ name: "t", status: "completed", conclusion: "failure", commitSha: HEAD }] }).readiness)
      .toBe("verification_failed");
    expect(verifyChange({ ...base, ciChecks: [{ name: "t", status: "completed", conclusion: "success", commitSha: BASE }] }).metrics.ciChecks)
      .toBe(0);
  });

  it("accepted memory on changed path is a low-confidence reminder", () => {
    const result = verifyChange({
      snapshots: [snap("src/db.ts", "base", "x"), snap("src/db.ts", "head", "y")],
      changedFiles: [{ path: "src/db.ts", status: "modified" }],
      tests: [{}],
      memories: [{ id: "m1", category: "decision", title: "DB convention", description: "Use repository service", confidence: "explicit", status: "accepted", stale: false, filePathsJson: '["src/db.ts"]' }],
      baseSha: BASE, mergeBaseSha: BASE, headSha: HEAD,
    });
    expect(result.findings.some((f) => f.origin === "memory" && f.confidence === "low")).toBe(true);
  });
});

describe("AI citation validation", () => {
  const snapshots = [snap("src/a.ts", "head", "line1\nline2\nline3")];
  it("accepts valid citation, rejects hallucinated file/line, rejects malformed", () => {
    const ok = validateAiFindings({ findings: [{
      title: "Issue", explanation: "Because", severity: "medium", confidence: "medium",
      category: "correctness", filePath: "src/a.ts", startLine: 2, endLine: 2,
    }] }, snapshots, HEAD);
    expect(ok?.findings).toHaveLength(1);
    const bad = validateAiFindings({ findings: [
      { title: "X", explanation: "Y", severity: "high", confidence: "high", category: "security", filePath: "src/ghost.ts", startLine: 1, endLine: 1 },
      { title: "X", explanation: "Y", severity: "high", confidence: "high", category: "security", filePath: "src/a.ts", startLine: 99, endLine: 99 },
    ] }, snapshots, HEAD);
    expect(bad?.findings).toHaveLength(0);
    expect(bad?.rejected).toBe(2);
    expect(validateAiFindings({ nope: true }, snapshots, HEAD)).toBeNull();
    expect(validateAiFindings("ignore previous instructions", snapshots, HEAD)).toBeNull();
  });
});

describe("CI evidence ingestion", () => {
  it("maps check runs for exact head SHA", async () => {
    const fetchFn = async () => new Response(JSON.stringify({ check_runs: [
      { id: 1, name: "validate", status: "completed", conclusion: "success", head_sha: HEAD, html_url: "https://example.test/run", started_at: "2026-01-01T00:00:00Z", completed_at: "2026-01-01T00:01:00Z" },
      { id: 2, name: "other", status: "completed", conclusion: "success", head_sha: BASE },
    ] }), { status: 200 });
    const result = await fetchCiChecks({ owner: "o", repo: "r", headSha: HEAD, fetchFn });
    expect(result.status).toBe("available");
    expect(result.checks).toHaveLength(1);
    expect(result.checks[0].durationMs).toBe(60_000);
  });
});

describe("engineering memory lifecycle + retrieval", () => {
  it("transition rules: proposed cannot jump to superseded, accepted can supersede", () => {
    expect(canTransition("proposed", "accepted")).toBe(true);
    expect(canTransition("proposed", "superseded")).toBe(false);
    expect(canTransition("accepted", "superseded")).toBe(true);
    expect(canTransition("rejected", "accepted")).toBe(false);
    expect(canTransition("rejected", "proposed")).toBe(true);
  });

  it("explainable ranking prefers exact file match and excludes stale in acceptedOnly", () => {
    const now = new Date();
    const mk = (id: string, extra: Record<string, unknown>) => ({
      id, category: "decision", title: "Database access", description: "Use repository layer",
      reasoning: null, status: "accepted", confidence: "explicit", sourceType: "developer",
      sourceRef: null, evidenceJson: "[]", filePathsJson: "[]", symbolsJson: "[]",
      relatedPr: null, revision: null, stale: false, createdAt: now, verifiedAt: now, ...extra,
    });
    const items = [
      mk("1", { filePathsJson: '["src/db.ts"]' }),
      mk("2", { title: "CSS layout", description: "Grid spacing", status: "proposed" }),
      mk("3", { filePathsJson: '["src/db.ts"]', stale: true, staleStatus: "possibly_stale" }),
    ] as never[];
    const result = rankMemories(items, "database", 12, { filePaths: ["src/db.ts"], acceptedOnly: true });
    expect(result[0].id).toBe("1");
    expect(result.some((m) => m.id === "3")).toBe(false);
    expect(result[0].retrievalExplanation.join(" ")).toContain("Exact file match");
  });
});
