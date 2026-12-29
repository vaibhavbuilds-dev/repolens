import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getAuthenticatedUser, authenticationRequiredResponse } from "@/lib/authz";
import { hashInvitationToken } from "@/lib/workspace/service";
export async function POST(_req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const user = await getAuthenticatedUser(); if (!user) return authenticationRequiredResponse();
  const { token } = await params;
  await prisma.workspaceInvitation.updateMany({ where: { tokenHash: hashInvitationToken(token), status: "pending" }, data: { status: "rejected" } });
  return NextResponse.json({ rejected: true });
}
