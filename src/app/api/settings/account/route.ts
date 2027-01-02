import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { authenticationRequiredResponse, getAuthenticatedUser } from "@/lib/authz";

/** Delete my account and everything it owns (projects, owned workspaces,
 *  saved AI key, memberships cascade in the database). */
export async function DELETE() {
  const user = await getAuthenticatedUser();
  if (!user) return authenticationRequiredResponse();
  await prisma.user.delete({ where: { id: user.id } });
  return NextResponse.json({ ok: true, deleted: true });
}
