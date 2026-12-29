import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { getAuthenticatedUser, authenticationRequiredResponse } from "@/lib/authz";
import { requireWorkspacePermission } from "@/lib/workspace/service";
import { ROLES, canManageMember } from "@/lib/workspace/permissions";
import { auditWorkspace } from "@/lib/workspace/service";
export async function GET(_req: NextRequest, { params }: { params: Promise<{ workspaceId: string }> }) {
  const user = await getAuthenticatedUser(); if (!user) return authenticationRequiredResponse();
  const { workspaceId } = await params;
  if (!(await requireWorkspacePermission(workspaceId, user.id, "members:read")))
    return NextResponse.json({ error: { code: "FORBIDDEN", message: "No access to this workspace." } }, { status: 403 });
  const [members, invitations] = await Promise.all([
    prisma.workspaceMembership.findMany({ where: { workspaceId }, include: { user: { select: { id: true, name: true, email: true, image: true, githubLogin: true } } }, orderBy: { createdAt: "asc" } }),
    prisma.workspaceInvitation.findMany({ where: { workspaceId, status: "pending" }, select: { id: true, email: true, role: true, status: true, expiresAt: true, createdAt: true }, orderBy: { createdAt: "desc" } }),
  ]);
  return NextResponse.json({ members, invitations });
}
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ workspaceId: string }> }) {
  const user = await getAuthenticatedUser(); if (!user) return authenticationRequiredResponse();
  const { workspaceId } = await params;
  const actor = await requireWorkspacePermission(workspaceId, user.id, "members:manage_roles");
  if (!actor) return NextResponse.json({ error: { code: "FORBIDDEN", message: "You cannot manage roles." } }, { status: 403 });
  const body = await req.json().catch(() => null);
  const parsed = z.object({ memberId: z.string().min(1), role: z.enum(ROLES).optional(), remove: z.boolean().optional(), transferOwnership: z.boolean().optional() }).safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: { code: "VALIDATION", message: "Invalid member update." } }, { status: 400 });
  const target = await prisma.workspaceMembership.findFirst({ where: { id: parsed.data.memberId, workspaceId } });
  if (!target) return NextResponse.json({ error: { code: "NOT_FOUND", message: "Member not found." } }, { status: 404 });
  if (parsed.data.transferOwnership) {
    if (actor.role !== "owner") return NextResponse.json({ error: { code: "FORBIDDEN", message: "Only the owner can transfer ownership." } }, { status: 403 });
    if (target.userId === user.id) return NextResponse.json({ error: { code: "VALIDATION", message: "You already own this workspace." } }, { status: 400 });
    await prisma.$transaction([
      prisma.workspaceMembership.update({ where: { id: target.id }, data: { role: "owner", status: "active" } }),
      prisma.workspaceMembership.updateMany({ where: { workspaceId, userId: user.id }, data: { role: "admin" } }),
      prisma.workspace.update({ where: { id: workspaceId }, data: { ownerId: target.userId } }),
    ]);
    await auditWorkspace(workspaceId, user.id, "ownership.transferred", "member", target.id, { toUserId: target.userId });
    return NextResponse.json({ transferred: true });
  }
  if (!canManageMember(actor.role, target.role, parsed.data.role))
    return NextResponse.json({ error: { code: "FORBIDDEN", message: "You cannot change that member or grant that role. Ownership moves only via transfer." } }, { status: 403 });
  if (parsed.data.remove) {
    const owners = await prisma.workspaceMembership.count({ where: { workspaceId, role: "owner", status: "active" } });
    if (target.role === "owner" && owners <= 1) return NextResponse.json({ error: { code: "LAST_OWNER", message: "Workspace must keep at least one owner." } }, { status: 400 });
    await prisma.workspaceMembership.delete({ where: { id: target.id } });
    await auditWorkspace(workspaceId, user.id, "member.removed", "member", target.id, { role: target.role });
    return NextResponse.json({ removed: true });
  }
  if (parsed.data.role) {
    if (target.role === "owner" && parsed.data.role !== "owner") {
      const owners = await prisma.workspaceMembership.count({ where: { workspaceId, role: "owner", status: "active" } });
      if (owners <= 1) return NextResponse.json({ error: { code: "LAST_OWNER", message: "Workspace must keep at least one owner. Transfer ownership first." } }, { status: 400 });
    }
    await prisma.workspaceMembership.update({ where: { id: target.id }, data: { role: parsed.data.role } });
    await auditWorkspace(workspaceId, user.id, "member.role_changed", "member", target.id, { from: target.role, to: parsed.data.role });
  }
  return NextResponse.json({ ok: true });
}
