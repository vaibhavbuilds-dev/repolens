import { auth } from "@/auth";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { resolveUserAIStatus } from "@/lib/ai/byok";
import { LandingClient } from "@/components/LandingClient";
import { projectAccessWhere } from "@/lib/authz";
import { ensurePersonalWorkspace } from "@/lib/workspace/service";

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const session = await auth();
  if (!session?.user?.id) redirect("/login");

  await ensurePersonalWorkspace(session.user.id, session.user.name ?? session.user.githubLogin).catch(() => null);
  const projects = await prisma.project.findMany({
    where: projectAccessWhere(session.user.id),
    orderBy: [{ updatedAt: "desc" }],
    take: 12,
    select: {
      id: true,
      name: true,
      sourceType: true,
      owner: true,
      defaultBranch: true,
      primaryLanguage: true,
      totalFiles: true,
      analysisStatus: true,
      lastAnalyzedAt: true,
    },
  });

  const demo = projects.find((p) => p.sourceType === "DEMO" && p.analysisStatus === "completed");
  const aiStatus = await resolveUserAIStatus(session.user.id);

  return (
    <LandingClient
      initialProjects={projects.map((p) => ({
        ...p,
        lastAnalyzedAt: p.lastAnalyzedAt ? p.lastAnalyzedAt.toISOString() : null,
      }))}
      demoProjectId={demo?.id ?? null}
      aiConfigured={aiStatus.configured}
      user={{
        name: session.user.name ?? null,
        githubLogin: session.user.githubLogin ?? "",
        image: session.user.image ?? null,
      }}
    />
  );
}
