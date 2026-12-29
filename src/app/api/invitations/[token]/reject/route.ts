import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getAuthenticatedUser, authenticationRequiredResponse } from "@/lib/authz";
import { hashInvitationToken } from "@/lib/workspace/service";
import { emailsMatch } from "@/lib/workspace/permissions";
export async function POST(_req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const user = await getAuthenticatedUser(); if (!user) return authenticationRequiredResponse();
  const { token } = await params;
  const invitation = await prisma.workspaceInvitation.findUnique({ where: { tokenHash: hashInvitationToken(token) } });
  const dbUser = await prisma.user.findUnique({ where: { id: user.id }, select: { email: true } });
  if (!invitation || !emailsMatch(dbUser?.email, invitation.email))
    return NextResponse.json({ error: { code: "INVALID_INVITATION", message: "Invitation is invalid." } }, { status: 404 });
  await prisma.workspaceInvitation.updateMany({ where: { id: invitation.id, status: "pending" }, data: { status: "rejected" } });
  return NextResponse.json({ rejected: true });
}
