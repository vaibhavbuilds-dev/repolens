import { describe, expect, it } from "vitest";
import { selectVerifiedEmails } from "@/lib/githubEmails";
import { evaluateNewCodeGate, isValidBaseline, type HealthResult } from "@/lib/health/engine";
import { auditData } from "@/lib/workspace/audit";

describe("GitHub verified email selection", () => {
  it("only verified addresses count, primary first", () => {
    expect(selectVerifiedEmails([
      { email: "a@x.com", primary: true, verified: false },
      { email: "B@x.com", primary: false, verified: true },
      { email: "c@x.com", primary: true, verified: true },
    ])).toEqual(["c@x.com", "b@x.com"]);
  });
  it("missing/unverified/private yields none", () => {
    expect(selectVerifiedEmails([])).toEqual([]);
    expect(selectVerifiedEmails(null)).toEqual([]);
    expect(selectVerifiedEmails([{ email: "a@x.com", verified: false, visibility: null }])).toEqual([]);
  });
});

describe("New-code baseline validity", () => {
  const base = { status: "completed", partial: false, revisionSha: "aaa", completeness: 90 };
  it("accepts complete different-revision baseline", () => {
    expect(isValidBaseline(base, "bbb")).toBe(true);
  });
  it("rejects partial, same-revision, unpinned, incomplete", () => {
    expect(isValidBaseline({ ...base, partial: true }, "bbb")).toBe(false);
    expect(isValidBaseline(base, "aaa")).toBe(false);
    expect(isValidBaseline({ ...base, revisionSha: null }, "bbb")).toBe(false);
    expect(isValidBaseline({ ...base, completeness: 20 }, "bbb")).toBe(false);
    expect(isValidBaseline(null, "bbb")).toBe(false);
  });
  it("invalid baseline is insufficient_evidence, never overall fallback", () => {
    const result = { findings: [], summary: { critical: 0, high: 0, vulnerableDependencies: 0 } } as unknown as HealthResult;
    expect(evaluateNewCodeGate({ maxCritical: 0 }, result, new Set(), false).status).toBe("insufficient_evidence");
    expect(evaluateNewCodeGate({ maxCritical: 0 }, result, null).status).toBe("insufficient_evidence");
  });
});

describe("audit metadata safety", () => {
  it("strips secret-like keys", () => {
    const d = auditData("w1", "u1", "invitation.created", "invitation", "i1",
      { email: "a@x.com", token: "nope", apiKey: "nope", role: "viewer" });
    expect(d.metadataJson).not.toContain("nope");
    expect(d.metadataJson).toContain("viewer");
  });
});
