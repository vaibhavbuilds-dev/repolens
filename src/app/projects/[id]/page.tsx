import { auth } from "@/auth";
import { prisma } from "@/lib/db";
import { isPublicDemoId, projectAccessWhere } from "@/lib/authz";
import { DashboardShell } from "@/components/dashboard/DashboardShell";
import { notFound, redirect } from "next/navigation";

export const dynamic = "force-dynamic";

export default async function ProjectDashboardPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const session = await auth();

  if (!session?.user?.id) {
    // Guests may open only the pre-made public demo, read-only.
    if (await isPublicDemoId(id)) {
      return (
        <DashboardShell
          projectId={id}
          user={{ name: "Guest (public demo)", githubLogin: "", image: null }}
        />
      );
    }
    redirect("/login");
  }

  const project = await prisma.project.findFirst({
    where: { id, ...projectAccessWhere(session.user.id) },
    select: { id: true },
  });
  if (!project) {
    if (await isPublicDemoId(id)) {
      return (
        <DashboardShell
          projectId={id}
          user={{
            name: session.user.name ?? null,
            githubLogin: session.user.githubLogin ?? "",
            image: session.user.image ?? null,
          }}
        />
      );
    }
    notFound();
  }

  return (
    <DashboardShell
      projectId={id}
      user={{
        name: session.user.name ?? null,
        githubLogin: session.user.githubLogin ?? "",
        image: session.user.image ?? null,
      }}
    />
  );
}
