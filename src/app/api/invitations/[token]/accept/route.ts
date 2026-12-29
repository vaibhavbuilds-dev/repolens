import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getAuthenticatedUser, authenticationRequiredResponse } from "@/lib/authz";
import { hashInvitationToken, auditWorkspace } from "@/lib/workspace/service";
import { emailsMatch } from "@/lib/workspace/permissions";
import { checkRateLimit } from "@/lib/rateLimit";
export async function POST(_req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const user = await getAuthenticatedUser(); if (!user) return authenticationRequiredResponse();
  if (!checkRateLimit(`invite-accept:${user.id}`, 10, 3600_000))
    return NextResponse.json({ error: { code: "RATE_LIMITED", message: "Too many invitation attempts." } }, { status: 429 });
  const { token } = await params;
  const invitation = await prisma.workspaceInvitation.findUnique({ where: { tokenHash: hashInvitationToken(token) } });
  if (!invitation || invitation.status !== "pending") return NextResponse.json({ error: { code: "INVALID_INVITATION", message: "Invitation is invalid or already used." } }, { status: 404 });
  if (invitation.expiresAt < new Date()) {
    await prisma.workspaceInvitation.updateMany({ where: { id: invitation.id, status: "pending" }, data: { status: "expired" } });
    return NextResponse.json({ error: { code: "EXPIRED", message: "Invitation expired. Ask for a new one." } }, { status: 410 });
  }
  // Identity check: only the invited, verified email may accept.
  const dbUser = await prisma.user.findUnique({ where: { id: user.id }, select: { email: true, emailVerified: true } });
  if (!dbUser?.email || !dbUser.emailVerified)
    return NextResponse.json({ error: { code: "EMAIL_NOT_VERIFIED", message: "Your account has no verified email. Verify your GitHub primary email, sign in again, then accept." } }, { status: 403 });
  if (!emailsMatch(dbUser.email, invitation.email))
    return NextResponse.json({ error: { code: "EMAIL_MISMATCH", message: "This invitation was sent to a different email address. Sign in with that account to accept." } }, { status: 403 });
  // Atomic single-use claim: concurrent accepts cannot both succeed.
  const claimed = await prisma.workspaceInvitation.updateMany({
    where: { id: invitation.id, status: "pending", expiresAt: { gt: new Date() } },
    data: { status: "accepted", acceptedById: user.id } });
  if (claimed.count !== 1) return NextResponse.json({ error: { code: "INVALID_INVITATION", message: "Invitation is invalid or already used." } }, { status: 409 });
  await prisma.workspaceMembership.upsert({ where: { workspaceId_userId: { workspaceId: invitation.workspaceId, userId: user.id } },
    create: { workspaceId: invitation.workspaceId, userId: user.id, role: invitation.role }, update: { status: "active", role: invitation.role } });
  await auditWorkspace(invitation.workspaceId, user.id, "invitation.accepted", "invitation", invitation.id, { role: invitation.role });
  return NextResponse.json({ workspaceId: invitation.workspaceId, role: invitation.role });
}
