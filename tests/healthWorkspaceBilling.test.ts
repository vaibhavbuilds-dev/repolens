import { describe, expect, it } from "vitest";
import { createHmac } from "crypto";
import { analyzeHealth, applyOsvResults, evaluateGate, parseManifests, findCycles, cyclomaticApprox } from "@/lib/health/engine";
import { can, canInviteRole } from "@/lib/workspace/permissions";
import { effectivePlanKey, getPlan } from "@/lib/billing/plans";
import { verifyStripeSignature, subscriptionStateFromEvent } from "@/lib/billing/stripe";
import { hashInvitationToken } from "@/lib/workspace/service";

const file = (path: string, content = "", lineCount = 10) => ({ path, language: "TypeScript", lineCount, size: content.length, category: "other", analysisStatus: "parsed", content });

describe("health engine", () => {
  it("flags large files, cycles, secrets (masked) and missing tests/readme", () => {
    const r = analyzeHealth({
      files: [file("src/a.ts", 'const apiKey = "sk-live-1234567890abcdef";', 900), file("src/b.ts", "import './a'", 20)],
      symbols: [{ name: "huge", kind: "function", filePath: "src/a.ts", startLine: 1, endLine: 400, exported: true }],
      edges: [{ sourcePath: "src/a.ts", targetPath: "src/b.ts", targetExternal: null, kind: "import", confidence: "verified" },
              { sourcePath: "src/b.ts", targetPath: "src/a.ts", targetExternal: null, kind: "import", confidence: "verified" }],
      revisionSha: "abc",
    }, []);
    const keys = r.findings.map((f) => f.findingKey);
    expect(keys.some((k) => k.startsWith("large-file"))).toBe(true);
    expect(keys.some((k) => k.startsWith("cycle"))).toBe(true);
    expect(keys).toContain("no-readme");
    const secret = r.findings.find((f) => f.ruleId === "hardcoded-secret");
    expect(secret).toBeTruthy();
    expect(secret!.description).not.toContain("sk-live-1234567890abcdef");
    expect(r.summary.coverage).toBe("unavailable");
  });
  it("OSV provider failure is unknown, never zero vulnerabilities", () => {
    const deps = parseManifests([file("package.json", JSON.stringify({ dependencies: { lodash: "^4.17.20" } }))]);
    expect(deps[0].packageName).toBe("lodash");
    const failed = applyOsvResults(deps, null);
    expect(failed[0].advisoryStatus).toBe("provider_failed");
    const r = analyzeHealth({ files: [file("package.json", JSON.stringify({ dependencies: { lodash: "4.17.20" } })), file("README.md", "# x")], symbols: [], edges: [] }, null);
    expect(r.summary.vulnerableDependencies).toBeNull();
    expect(r.scores.dependency.score).toBeNull();
  });
  it("quality gate: insufficient evidence when vuln count unknown", () => {
    const r = analyzeHealth({ files: [file("README.md", "# x"), file("src/a.test.ts", "test", 5), file("src/a.ts", "export const a=1", 5)], symbols: [], edges: [] }, null);
    expect(evaluateGate({ maxCritical: 0 }, r).status).toBe("passed");
    const withDeps = analyzeHealth({ files: [file("package.json", JSON.stringify({ dependencies: { x: "1.0.0" } })), file("README.md", "#")], symbols: [], edges: [] }, null);
    expect(evaluateGate({ maxVulnerableDependencies: 0 }, withDeps).status).toBe("insufficient_evidence");
  });
  it("complexity approximation and cycle detection", () => {
    expect(cyclomaticApprox("if(a && b){ for(;;){} }")).toBeGreaterThan(2);
    expect(findCycles([{ sourcePath: "a", targetPath: "b", targetExternal: null, kind: "import", confidence: "verified" },
      { sourcePath: "b", targetPath: "a", targetExternal: null, kind: "import", confidence: "verified" }]).length).toBe(1);
  });
});
describe("rbac", () => {
  it("billing manager has no source access; viewer cannot run analysis", () => {
    expect(can("billing_manager", "project:read")).toBe(false);
    expect(can("billing_manager", "billing:manage")).toBe(true);
    expect(can("viewer", "health:run")).toBe(false);
    expect(can("developer", "health:run")).toBe(true);
    expect(can("admin", "workspace:transfer")).toBe(false);
    expect(can("owner", "workspace:delete")).toBe(true);
  });
  it("invitation role escalation blocked", () => {
    expect(canInviteRole("developer", "admin")).toBe(false);
    expect(canInviteRole("admin", "developer")).toBe(true);
    expect(canInviteRole("owner", "owner")).toBe(false);
    expect(hashInvitationToken("abc")).not.toContain("abc");
    expect(hashInvitationToken("abc")).toBe(hashInvitationToken("abc"));
  });
});
describe("billing", () => {
  it("entitlements only from verified active subscription; canceled keeps paid period", () => {
    expect(effectivePlanKey(null)).toBe("free");
    expect(effectivePlanKey({ planKey: "team", status: "incomplete" })).toBe("free");
    expect(effectivePlanKey({ planKey: "team", status: "active" })).toBe("team");
    expect(effectivePlanKey({ planKey: "pro", status: "canceled", currentPeriodEnd: new Date(Date.now() + 86400000) })).toBe("pro");
    expect(effectivePlanKey({ planKey: "pro", status: "canceled", currentPeriodEnd: new Date(Date.now() - 86400000) })).toBe("free");
    expect(getPlan("free").limits.members).toBe(1);
  });
  it("webhook signature verification", () => {
    const secret = "whsec_test"; const body = JSON.stringify({ id: "evt_1" });
    const t = Math.floor(Date.now() / 1000);
    const sig = createHmac("sha256", secret).update(`${t}.${body}`).digest("hex");
    expect(verifyStripeSignature(body, `t=${t},v1=${sig}`, secret)).toBe(true);
    expect(verifyStripeSignature(body, `t=${t},v1=deadbeef`, secret)).toBe(false);
    expect(verifyStripeSignature(body, null, secret)).toBe(false);
  });
  it("checkout completion alone does not activate; subscription event does", () => {
    const checkout = subscriptionStateFromEvent({ id: "e1", type: "checkout.session.completed",
      data: { object: { subscription: "sub_1", customer: "cus_1", metadata: { workspaceId: "w1", planKey: "team" } } } });
    expect(checkout!.status).toBe("incomplete");
    expect(effectivePlanKey({ planKey: checkout!.planKey!, status: checkout!.status })).toBe("free");
    const sub = subscriptionStateFromEvent({ id: "e2", type: "customer.subscription.updated",
      data: { object: { id: "sub_1", customer: "cus_1", status: "active", current_period_end: 2000000000,
        metadata: { workspaceId: "w1", planKey: "team" }, items: { data: [{ quantity: 5 }] } } } });
    expect(sub!.status).toBe("active"); expect(sub!.seatQuantity).toBe(5);
  });
});
