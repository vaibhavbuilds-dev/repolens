import { auth } from "@/auth";
import { prisma } from "@/lib/db";
import { notFound, redirect } from "next/navigation";
import { PullRequestImpactView } from "@/components/dashboard/PullRequestImpactView";

export const dynamic = "force-dynamic";

export default async function PullRequestImpactPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  if (!session?.user?.id) redirect("/login");
  const { id } = await params;
  const project = await prisma.project.findFirst({ where: { id, userId: session.user.id }, select: { id: true } });
  if (!project) notFound();
  return <PullRequestImpactView projectId={id} />;
}
