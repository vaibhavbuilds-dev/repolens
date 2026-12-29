import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getAuthenticatedUser, authenticationRequiredResponse } from "@/lib/authz";
import { requireWorkspacePermission } from "@/lib/workspace/service";
export async function GET(req: NextRequest, { params }: { params: Promise<{ workspaceId: string }> }) {
  const user = await getAuthenticatedUser(); if (!user) return authenticationRequiredResponse();
  const { workspaceId } = await params;
  if (!(await requireWorkspacePermission(workspaceId, user.id, "workspace:manage")))
    return NextResponse.json({ error: { code: "FORBIDDEN", message: "Audit history is visible to workspace owners/admins." } }, { status: 403 });
  const take = Math.min(200, Math.max(1, Number(new URL(req.url).searchParams.get("take") ?? 100) || 100));
  const events = await prisma.workspaceAuditEvent.findMany({ where: { workspaceId },
    orderBy: { createdAt: "desc" }, take,
    include: { actor: { select: { id: true, name: true, githubLogin: true } } } });
  return NextResponse.json({ events });
}
