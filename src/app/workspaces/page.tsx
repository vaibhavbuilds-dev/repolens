import { auth } from "@/auth";
import { redirect } from "next/navigation";
import WorkspacesView from "@/components/workspace/WorkspacesView";
export const dynamic = "force-dynamic";
export default async function WorkspacesPage() {
  const session = await auth();
  if (!session?.user?.id) redirect("/login");
  return <WorkspacesView />;
}
