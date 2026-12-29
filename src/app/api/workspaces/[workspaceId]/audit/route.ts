import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getAuthenticatedUser, authenticationRequiredResponse } from "@/lib/authz";
import { requireWorkspacePermission } from "@/lib/workspace/service";
export async function GET(req: NextRequest, { params }: { params: Promise<{ workspaceId: string }> }) {
  const user = await getAuthenticatedUser(); if (!user) return authenticationRequiredResponse();
  const { workspaceId } = await params;
  if (!(await requireWorkspacePermission(workspaceId, user.id, "workspace:manage")))
    return NextResponse.json({ error: { code: "FORBIDDEN", message: "Audit history is visible to workspace owners/admins." } }, { status: 403 });
  const sp = new URL(req.url).searchParams;
  const take = Math.min(200, Math.max(1, Number(sp.get("take") ?? 100) || 100));
  const cursor = sp.get("cursor");
  const rows = await prisma.workspaceAuditEvent.findMany({ where: { workspaceId },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: take + 1,
    ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    include: { actor: { select: { id: true, name: true, githubLogin: true } } } });
  const hasMore = rows.length > take;
  const events = hasMore ? rows.slice(0, take) : rows;
  return NextResponse.json({ events, nextCursor: hasMore ? events[events.length - 1].id : null });
}
