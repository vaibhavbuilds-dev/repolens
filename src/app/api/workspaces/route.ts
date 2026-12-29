import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { getAuthenticatedUser, authenticationRequiredResponse } from "@/lib/authz";
import { ensurePersonalWorkspace, auditWorkspace } from "@/lib/workspace/service";
import { slugify } from "@/lib/workspace/permissions";
import { workspacePlan } from "@/lib/billing/entitlements";
export async function GET() {
  const user = await getAuthenticatedUser();
  if (!user) return authenticationRequiredResponse();
  await ensurePersonalWorkspace(user.id).catch(() => null);
  const memberships = await prisma.workspaceMembership.findMany({
    where: { userId: user.id, status: "active", workspace: { archivedAt: null } },
    include: { workspace: { include: { _count: { select: { projects: true, memberships: true } }, subscription: true } } },
    orderBy: { createdAt: "asc" } });
  const workspaces = await Promise.all(memberships.map(async (m) => ({
    id: m.workspace.id, name: m.workspace.name, slug: m.workspace.slug, type: m.workspace.type,
    role: m.role, projectCount: m.workspace._count.projects, memberCount: m.workspace._count.memberships,
    plan: (await workspacePlan(m.workspace.id)).key,
    subscriptionStatus: m.workspace.subscription?.status ?? "free",
  })));
  return NextResponse.json({ workspaces });
}
export async function POST(req: NextRequest) {
  const user = await getAuthenticatedUser();
  if (!user) return authenticationRequiredResponse();
  const body = await req.json().catch(() => null);
  const parsed = z.object({ name: z.string().min(1).max(80) }).safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: { code: "VALIDATION", message: "Workspace name required." } }, { status: 400 });
  const slug = `${slugify(parsed.data.name)}-${Math.random().toString(36).slice(2, 8)}`;
  const workspace = await prisma.workspace.create({ data: { name: parsed.data.name, slug, type: "team", ownerId: user.id,
    memberships: { create: { userId: user.id, role: "owner" } } } });
  await auditWorkspace(workspace.id, user.id, "workspace.created", "workspace", workspace.id, { type: "team" });
  return NextResponse.json({ workspace: { id: workspace.id, name: workspace.name, slug: workspace.slug, type: workspace.type, role: "owner" },
    note: "Team collaboration (inviting members) requires a plan with team seats; this owner-only workspace can be upgraded first." }, { status: 201 });
}
