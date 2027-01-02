import { beforeEach, describe, expect, it, vi } from "vitest";

const { authMock, findFirstMock, findUniqueMock } = vi.hoisted(() => ({
  authMock: vi.fn(),
  findFirstMock: vi.fn(),
  findUniqueMock: vi.fn(),
}));

vi.mock("@/auth", () => ({ auth: authMock }));
vi.mock("@/lib/db", () => ({
  prisma: { project: { findFirst: findFirstMock, findUnique: findUniqueMock } },
}));

import { getAuthenticatedUser, requireProjectAccess } from "@/lib/authz";

beforeEach(() => {
  authMock.mockReset();
  findFirstMock.mockReset();
  findUniqueMock.mockReset();
  findUniqueMock.mockResolvedValue(null);
});

describe("project authentication and ownership", () => {
  it("rejects requests without an authenticated session for non-demo projects", async () => {
    authMock.mockResolvedValue(null);
    const result = await requireProjectAccess("project-a");
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.response.status).toBe(401);
  });

  it("allows guests to read only the public demo", async () => {
    authMock.mockResolvedValue(null);
    findUniqueMock.mockResolvedValue({ slug: "taskpulse-demo", sourceType: "DEMO", userId: null });
    const result = await requireProjectAccess("demo-id");
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.role).toBe("viewer");
  });

  it("guests cannot run analysis on the public demo", async () => {
    authMock.mockResolvedValue(null);
    findUniqueMock.mockResolvedValue({ slug: "taskpulse-demo", sourceType: "DEMO", userId: null });
    const result = await requireProjectAccess("demo-id", "analysis:run");
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.response.status).toBe(401);
  });

  it("returns 404 when the project is not owned by the signed-in user", async () => {
    authMock.mockResolvedValue({ user: { id: "user-a", githubLogin: "alice" } });
    findFirstMock.mockResolvedValue(null);
    const result = await requireProjectAccess("project-b");
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.response.status).toBe(404);
    expect(findFirstMock).toHaveBeenCalledWith({
      where: { id: "project-b" },
      select: { userId: true, workspaceId: true },
    });
  });

  it("allows access only after matching the project owner", async () => {
    authMock.mockResolvedValue({ user: { id: "user-a", githubLogin: "alice" } });
    findFirstMock.mockResolvedValue({ userId: "user-a", workspaceId: null });
    const result = await requireProjectAccess("project-a");
    expect(result).toEqual({ ok: true, user: { id: "user-a", githubLogin: "alice" }, role: "owner" });
  });

  it("returns the signed-in user stable database ID", async () => {
    authMock.mockResolvedValue({ user: { id: "user-a", githubLogin: "alice" } });
    await expect(getAuthenticatedUser()).resolves.toEqual({ id: "user-a", githubLogin: "alice" });
  });
});
