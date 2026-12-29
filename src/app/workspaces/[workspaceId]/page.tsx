import { auth } from "@/auth";
import { redirect } from "next/navigation";
import WorkspaceDetailView from "@/components/workspace/WorkspaceDetailView";
export const dynamic = "force-dynamic";
export default async function WorkspacePage({ params }: { params: Promise<{ workspaceId: string }> }) {
  const session = await auth();
  if (!session?.user?.id) redirect("/login");
  const { workspaceId } = await params;
  return <WorkspaceDetailView workspaceId={workspaceId} />;
}
