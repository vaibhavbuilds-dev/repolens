import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { prisma } from "@/lib/db";
import { getProjectRole, projectAccessWhere } from "@/lib/workspace/service";
import { can, type Permission } from "@/lib/workspace/permissions";
import { GUEST_DEMO_USER, isPublicDemoProject, PUBLIC_DEMO_SLUG } from "@/lib/publicDemo";
export { projectAccessWhere };

export async function getAuthenticatedUser() {
  const session = await auth();
  if (!session?.user?.id) return null;
  return {
    id: session.user.id,
    githubLogin: session.user.githubLogin ?? "",
  };
}

/** Guest access: only the pre-made public demo, only read permissions. */
async function guestDemoAccess(projectId: string, permission: Permission) {
  if (permission !== "project:read" && permission !== "health:read") return null;
  const project = await prisma.project.findUnique({
    where: { id: projectId },
    select: { slug: true, sourceType: true, userId: true },
  });
  if (!isPublicDemoProject(project)) return null;
  return { ok: true as const, user: { ...GUEST_DEMO_USER }, role: "viewer" as const };
}

export async function isPublicDemoId(projectId: string): Promise<boolean> {
  const project = await prisma.project.findUnique({
    where: { id: projectId },
    select: { slug: true, sourceType: true, userId: true },
  });
  return isPublicDemoProject(project);
}

export { PUBLIC_DEMO_SLUG };

export async function requireProjectAccess(projectId: string, permission: Permission = "project:read") {
  const user = await getAuthenticatedUser();
  if (!user) {
    const guest = await guestDemoAccess(projectId, permission);
    if (guest) return guest;
    return {
      ok: false as const,
      response: NextResponse.json(
        {
          error: {
            code: "AUTH_REQUIRED",
            message: "Sign in with GitHub to access RepoLens projects. The public demo at /demo needs no login.",
            recoveryAction: "Sign in and retry the request.",
            retryable: false,
          },
        },
        { status: 401 }
      ),
    };
  }

  const role = await getProjectRole(projectId, user.id);
  const ownedProject = role && can(role, permission) ? { id: projectId } : null;

  if (!ownedProject) {
    const guest = await guestDemoAccess(projectId, permission);
    if (guest) return { ok: true as const, user, role: "viewer" as const };
    return {
      ok: false as const,
      response: NextResponse.json(
        {
          error: {
            code: "PROJECT_NOT_FOUND",
            message: "Project not found.",
            recoveryAction: "Return to your project list and select one of your projects.",
            retryable: false,
          },
        },
        { status: 404 }
      ),
    };
  }

  return { ok: true as const, user, role };
}

export function authenticationRequiredResponse() {
  return NextResponse.json(
    {
      error: {
        code: "AUTH_REQUIRED",
        message: "Sign in with GitHub to use RepoLens.",
        recoveryAction: "Open the login page and sign in with GitHub.",
        retryable: false,
      },
    },
    { status: 401 }
  );
}
