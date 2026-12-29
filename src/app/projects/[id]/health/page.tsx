import { auth } from "@/auth";
import { prisma } from "@/lib/db";
import { projectAccessWhere } from "@/lib/authz";
import HealthView from "@/components/health/HealthView";
import { notFound, redirect } from "next/navigation";
export const dynamic = "force-dynamic";
export default async function HealthPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  if (!session?.user?.id) redirect("/login");
  const { id } = await params;
  const project = await prisma.project.findFirst({ where: { id, ...projectAccessWhere(session.user.id) }, select: { id: true } });
  if (!project) notFound();
  return <HealthView projectId={id} />;
}
