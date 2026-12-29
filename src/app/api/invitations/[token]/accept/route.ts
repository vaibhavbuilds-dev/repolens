import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getAuthenticatedUser, authenticationRequiredResponse } from "@/lib/authz";
import { hashInvitationToken, auditData } from "@/lib/workspace/service";
import { checkRateLimit } from "@/lib/rateLimit";
import { effectivePlanKey, effectiveSeatLimit, getPlan } from "@/lib/billing/plans";

class AcceptError extends Error { constructor(public code: string, message: string, public status: number) { super(message); } }

/** Invitation acceptance is ONE transaction: claim + seat check + membership
 *  + audit commit or roll back together. No consumed invitation without
 *  membership, no double acceptance, no seat bypass. Identity requires a
 *  GitHub-verified email matching the invited address. */
export async function POST(_req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const user = await getAuthenticatedUser(); if (!user) return authenticationRequiredResponse();
  if (!checkRateLimit(`invite-accept:${user.id}`, 10, 3600_000))
    return NextResponse.json({ error: { code: "RATE_LIMITED", message: "Too many invitation attempts." } }, { status: 429 });
  const { token } = await params;
  try {
    const result = await prisma.$transaction(async (tx) => {
      const invitation = await tx.workspaceInvitation.findUnique({ where: { tokenHash: hashInvitationToken(token) } });
      if (!invitation || invitation.status !== "pending")
        throw new AcceptError("INVALID_INVITATION", "Invitation is invalid or already used.", 404);
      if (invitation.expiresAt < new Date())
        throw new AcceptError("EXPIRED", "Invitation expired. Ask for a new one.", 410);
      const dbUser = await tx.user.findUnique({ where: { id: user.id },
        select: { email: true, emailVerified: true, verifiedEmailsJson: true } });
      let verified: string[] = [];
      try { verified = JSON.parse(dbUser?.verifiedEmailsJson ?? "[]"); } catch { verified = []; }
      if (dbUser?.emailVerified && dbUser.email) verified = [...new Set([...verified, dbUser.email.toLowerCase()])];
      if (!verified.length)
        throw new AcceptError("EMAIL_NOT_VERIFIED", "Your account has no GitHub-verified email. Verify your email on GitHub, sign in again, then accept.", 403);
      if (!verified.includes(invitation.email.toLowerCase()))
        throw new AcceptError("EMAIL_MISMATCH", "This invitation was sent to a different email address. Sign in with that account to accept.", 403);
      // Seat capacity re-checked inside the transaction. Pending invitations
      // reserve seats; this invitation's own reservation converts to active.
      const [sub, active, pending] = await Promise.all([
        tx.subscription.findUnique({ where: { workspaceId: invitation.workspaceId } }),
        tx.workspaceMembership.count({ where: { workspaceId: invitation.workspaceId, status: "active" } }),
        tx.workspaceInvitation.count({ where: { workspaceId: invitation.workspaceId, status: "pending", expiresAt: { gt: new Date() } } }),
      ]);
      const alreadyMember = await tx.workspaceMembership.findFirst({
        where: { workspaceId: invitation.workspaceId, userId: user.id, status: "active" } });
      const limit = effectiveSeatLimit(getPlan(effectivePlanKey(sub)), sub?.seatQuantity);
      if (!alreadyMember && active + pending > limit)
        throw new AcceptError("SEAT_LIMIT", "This workspace has no available seats. Ask the owner to upgrade or free a seat.", 402);
      const claimed = await tx.workspaceInvitation.updateMany({
        where: { id: invitation.id, status: "pending", expiresAt: { gt: new Date() } },
        data: { status: "accepted", acceptedById: user.id } });
      if (claimed.count !== 1)
        throw new AcceptError("INVALID_INVITATION", "Invitation is invalid or already used.", 409);
      await tx.workspaceMembership.upsert({
        where: { workspaceId_userId: { workspaceId: invitation.workspaceId, userId: user.id } },
        create: { workspaceId: invitation.workspaceId, userId: user.id, role: invitation.role },
        update: { status: "active", role: invitation.role } });
      await tx.workspaceAuditEvent.create({
        data: auditData(invitation.workspaceId, user.id, "invitation.accepted", "invitation", invitation.id, { role: invitation.role }) });
      return { workspaceId: invitation.workspaceId, role: invitation.role };
    }, { isolationLevel: "Serializable" });
    return NextResponse.json(result);
  } catch (err) {
    if (err instanceof AcceptError)
      return NextResponse.json({ error: { code: err.code, message: err.message } }, { status: err.status });
    throw err;
  }
}
