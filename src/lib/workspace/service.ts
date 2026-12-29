import { createHash, randomBytes } from "crypto";
import { prisma } from "@/lib/db";
import { can, slugify, type Permission, type Role } from "./permissions";
import { auditData } from "./audit";
export { auditData };

/** Create (or return) the user's personal workspace and adopt their existing
 *  projects into it. Additive and idempotent: projects keep userId, nothing
 *  becomes team-visible, no project is moved away from its owner. */
export async function ensurePersonalWorkspace(userId: string, displayName?: string) {
  let ws = await prisma.workspace.findFirst({ where: { ownerId: userId, type: "personal", archivedAt: null } });
  if (!ws) {
    const base = slugify(displayName || "personal");
    ws = await prisma.workspace.create({
      data: { name: displayName ? `${displayName} (personal)` : "Personal", slug: `${base}-${userId.slice(-6).toLowerCase()}`, type: "personal", ownerId: userId,
        memberships: { create: { userId, role: "owner" } } },
    });
  }
  await prisma.project.updateMany({ where: { userId, workspaceId: null }, data: { workspaceId: ws.id } });
  return ws;
}
export async function getMembership(workspaceId: string, userId: string) {
  return prisma.workspaceMembership.findFirst({ where: { workspaceId, userId, status: "active" } });
}
export async function requireWorkspacePermission(workspaceId: string, userId: string, permission: Permission) {
  const membership = await getMembership(workspaceId, userId);
  if (!membership || !can(membership.role, permission)) return null;
  return membership;
}
/** Project access: direct owner, or active workspace member whose role may read projects (billing_manager excluded). */
export function projectAccessWhere(userId: string) {
  return { OR: [
    { userId },
    { workspace: { memberships: { some: { userId, status: "active", role: { in: ["owner", "admin", "developer", "analyst", "viewer"] } } } } },
  ] };
}
export async function getProjectRole(projectId: string, userId: string): Promise<Role | null> {
  const project = await prisma.project.findFirst({ where: { id: projectId }, select: { userId: true, workspaceId: true } });
  if (!project) return null;
  if (project.userId === userId) return "owner";
  if (!project.workspaceId) return null;
  const m = await getMembership(project.workspaceId, userId);
  return (m?.role as Role) ?? null;
}
export function hashInvitationToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}
export function newInvitationToken(): string { return randomBytes(32).toString("base64url"); }
/** Email delivery abstraction. Without a provider configured, invitations are
 *  delivered by copyable link in the UI (development mode) — never silently. */
export function emailProviderConfigured(): boolean { return Boolean(process.env.EMAIL_PROVIDER_API_KEY); }
export async function sendInvitationEmail(email: string, link: string): Promise<{ sent: boolean; mode: string }> {
  if (!emailProviderConfigured()) return { sent: false, mode: "dev_link" };
  // Provider integration point: POST to configured provider. Kept generic so
  // no vendor SDK/secret handling is invented here.
  const res = await fetch(process.env.EMAIL_PROVIDER_URL || "https://api.resend.com/emails", {
    method: "POST",
    headers: { authorization: `Bearer ${process.env.EMAIL_PROVIDER_API_KEY}`, "content-type": "application/json" },
    body: JSON.stringify({ to: email, subject: "You were invited to a RepoLens workspace", text: `Accept your invitation: ${link}` }),
  }).catch(() => null);
  return { sent: Boolean(res?.ok), mode: "provider" };
}

/** Durable audit trail for sensitive workspace actions. Never store tokens/secrets. */
/** Audit failures are NOT swallowed: callers in transactions roll back with
 *  the operation; standalone callers surface the error. */
export async function auditWorkspace(workspaceId: string, actorId: string | null, action: string,
  targetType = "", targetId: string | null = null, metadata: Record<string, unknown> = {}) {
  return prisma.workspaceAuditEvent.create({ data: auditData(workspaceId, actorId, action, targetType, targetId, metadata) });
}
/** Resolve which workspace a new import belongs to. Defaults to personal;
 *  an explicit workspace requires active membership with project:create. */
export async function resolveImportWorkspace(userId: string, workspaceId?: string | null) {
  if (!workspaceId) return ensurePersonalWorkspace(userId);
  const membership = await requireWorkspacePermission(workspaceId, userId, "project:create");
  if (!membership) return null;
  return prisma.workspace.findFirst({ where: { id: workspaceId, archivedAt: null } });
}
