import { describe, expect, it } from "vitest";
import { getPlan, repositoryEntitlementDecision } from "@/lib/billing/plans";

describe("repository limit: workspace owner bypass", () => {
  const free = getPlan("free");

  it("owner with more projects than the free limit can still import", () => {
    const check = repositoryEntitlementDecision(free, 10, true);
    expect(check.allowed).toBe(true);
    expect(check.ownerBypass).toBe(true);
    expect(check.used).toBe(10);
    expect(check.limit).toBe(free.limits.repositories);
  });

  it("non-owner member at/over the free limit stays blocked", () => {
    expect(repositoryEntitlementDecision(free, free.limits.repositories, false).allowed).toBe(false);
    const over = repositoryEntitlementDecision(free, 10, false);
    expect(over.allowed).toBe(false);
    expect(over.ownerBypass).toBeUndefined();
    expect(over.reason).toContain("Upgrade");
  });

  it("non-owner under the limit is allowed without bypass", () => {
    const check = repositoryEntitlementDecision(free, 1, false);
    expect(check.allowed).toBe(true);
    expect(check.ownerBypass).toBeUndefined();
  });
});
