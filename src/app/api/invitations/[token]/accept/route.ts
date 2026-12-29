import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getAuthenticatedUser, authenticationRequiredResponse } from "@/lib/authz";
import { hashInvitationToken } from "@/lib/workspace/service";
export async function POST(_req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const user = await getAuthenticatedUser(); if (!user) return authenticationRequiredResponse();
  const { token } = await params;
  const invitation = await prisma.workspaceInvitation.findUnique({ where: { tokenHash: hashInvitationToken(token) } });
  if (!invitation || invitation.status !== "pending") return NextResponse.json({ error: { code: "INVALID_INVITATION", message: "Invitation is invalid or already used." } }, { status: 404 });
  if (invitation.expiresAt < new Date()) {
    await prisma.workspaceInvitation.update({ where: { id: invitation.id }, data: { status: "expired" } });
    return NextResponse.json({ error: { code: "EXPIRED", message: "Invitation expired. Ask for a new one." } }, { status: 410 });
  }
  await prisma.$transaction([
    prisma.workspaceMembership.upsert({ where: { workspaceId_userId: { workspaceId: invitation.workspaceId, userId: user.id } },
      create: { workspaceId: invitation.workspaceId, userId: user.id, role: invitation.role }, update: { status: "active" } }),
    prisma.workspaceInvitation.update({ where: { id: invitation.id }, data: { status: "accepted", acceptedById: user.id } }),
  ]);
  return NextResponse.json({ workspaceId: invitation.workspaceId, role: invitation.role });
}
