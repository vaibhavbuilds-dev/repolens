import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { isPublicDemoProject } from "@/lib/publicDemo";
import { buildPrComment, verifyGitHubSignature } from "@/lib/githubWebhook";
import { RETENTION_DAYS, retentionCutoff } from "@/lib/retention";
import { GITHUB_OAUTH_SCOPE } from "@/lib/githubConnection";

describe("public demo", () => {
  it("only the ownerless bundled demo is public", () => {
    expect(isPublicDemoProject({ slug: "taskpulse-demo", sourceType: "DEMO", userId: null })).toBe(true);
    expect(isPublicDemoProject({ slug: "taskpulse-demo-user1", sourceType: "DEMO", userId: "u1" })).toBe(false);
    expect(isPublicDemoProject({ slug: "taskpulse-demo", sourceType: "GITHUB", userId: null })).toBe(false);
    expect(isPublicDemoProject(null)).toBe(false);
  });
});

describe("github webhook signature", () => {
  const secret = "test-secret";
  const body = JSON.stringify({ action: "opened" });
  const sig = "sha256=" + createHmac("sha256", secret).update(body).digest("hex");
  it("accepts a valid signature", () => {
    expect(verifyGitHubSignature(body, sig, secret)).toBe(true);
  });
  it("rejects tampered body, wrong secret and missing header", () => {
    expect(verifyGitHubSignature(body + "x", sig, secret)).toBe(false);
    expect(verifyGitHubSignature(body, sig, "other")).toBe(false);
    expect(verifyGitHubSignature(body, null, secret)).toBe(false);
  });
});

describe("pr comment", () => {
  it("lists changed and impacted files and stays neutral", () => {
    const text = buildPrComment({ projectName: "acme/app", prNumber: 7,
      changedFiles: ["src/a.ts"], impactedFiles: ["src/b.ts"],
      projectUrl: "https://example.com/projects/1/pull-requests" });
    expect(text).toContain("src/a.ts");
    expect(text).toContain("src/b.ts");
    expect(text).toContain("neutral check");
  });
});

describe("retention + oauth scope", () => {
  it("cutoff is days before now", () => {
    const now = new Date("2027-01-02T00:00:00Z");
    expect(retentionCutoff(90, now).toISOString()).toBe("2026-10-04T00:00:00.000Z");
    expect(RETENTION_DAYS.webhookEvents).toBe(90);
  });
  it("oauth scope includes repo for private import", () => {
    expect(GITHUB_OAUTH_SCOPE.split(" ")).toContain("repo");
  });
});
