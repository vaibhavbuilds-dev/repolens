import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { getAuthenticatedUser, authenticationRequiredResponse } from "@/lib/authz";
import { requireWorkspacePermission, hashInvitationToken, newInvitationToken, sendInvitationEmail, auditWorkspace } from "@/lib/workspace/service";
import { canInviteRole, ROLES } from "@/lib/workspace/permissions";
import { checkEntitlement } from "@/lib/billing/entitlements";
import { checkRateLimit } from "@/lib/rateLimit";
export async function POST(req: NextRequest, { params }: { params: Promise<{ workspaceId: string }> }) {
  const user = await getAuthenticatedUser(); if (!user) return authenticationRequiredResponse();
  const { workspaceId } = await params;
  const actor = await requireWorkspacePermission(workspaceId, user.id, "members:invite");
  if (!actor) return NextResponse.json({ error: { code: "FORBIDDEN", message: "You cannot invite members." } }, { status: 403 });
  if (!checkRateLimit(`invite:${user.id}`, 20, 3600_000)) return NextResponse.json({ error: { code: "RATE_LIMITED", message: "Too many invitations." } }, { status: 429 });
  const body = await req.json().catch(() => null);
  const parsed = z.object({ email: z.string().email().max(200), role: z.enum(ROLES).default("viewer") }).safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: { code: "VALIDATION", message: "Valid email and role required." } }, { status: 400 });
  if (!canInviteRole(actor.role, parsed.data.role)) return NextResponse.json({ error: { code: "FORBIDDEN", message: "You cannot invite that role." } }, { status: 403 });
  const ent = await checkEntitlement(workspaceId, "member");
  if (!ent.allowed) return NextResponse.json({ error: { code: "ENTITLEMENT_LIMIT", message: ent.reason } }, { status: 402 });
  const email = parsed.data.email.toLowerCase();
  const existingUser = await prisma.user.findFirst({ where: { email }, select: { id: true } });
  if (existingUser && await prisma.workspaceMembership.findFirst({ where: { workspaceId, userId: existingUser.id } }))
    return NextResponse.json({ error: { code: "ALREADY_MEMBER", message: "That user is already a member." } }, { status: 409 });
  await prisma.workspaceInvitation.updateMany({ where: { workspaceId, email, status: "pending" }, data: { status: "revoked" } });
  const token = newInvitationToken();
  const invitation = await prisma.workspaceInvitation.create({ data: {
    workspaceId, email, role: parsed.data.role, tokenHash: hashInvitationToken(token),
    invitedById: user.id, expiresAt: new Date(Date.now() + 7 * 24 * 3600_000) } });
  const origin = process.env.NEXT_PUBLIC_APP_URL || new URL(req.url).origin;
  const link = `${origin}/invitations/${token}`;
  const delivery = await sendInvitationEmail(email, link);
  await auditWorkspace(workspaceId, user.id, "invitation.created", "invitation", invitation.id, { email, role: invitation.role });
  // The raw token is returned once to the inviter for copy-link delivery when
  // no email provider is configured; only its hash is stored.
  return NextResponse.json({ invitation: { id: invitation.id, email, role: invitation.role, expiresAt: invitation.expiresAt },
    delivery, inviteLink: delivery.sent ? null : link }, { status: 201 });
}
export async function DELETE(req: NextRequest, { params }: { params: Promise<{ workspaceId: string }> }) {
  const user = await getAuthenticatedUser(); if (!user) return authenticationRequiredResponse();
  const { workspaceId } = await params;
  if (!(await requireWorkspacePermission(workspaceId, user.id, "members:invite")))
    return NextResponse.json({ error: { code: "FORBIDDEN", message: "You cannot manage invitations." } }, { status: 403 });
  const body = await req.json().catch(() => null);
  const parsed = z.object({ invitationId: z.string().min(1) }).safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: { code: "VALIDATION", message: "invitationId required." } }, { status: 400 });
  await prisma.workspaceInvitation.updateMany({ where: { id: parsed.data.invitationId, workspaceId, status: "pending" }, data: { status: "revoked" } });
  await auditWorkspace(workspaceId, user.id, "invitation.revoked", "invitation", parsed.data.invitationId);
  return NextResponse.json({ revoked: true });
}
