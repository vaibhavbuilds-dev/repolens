import { redirect } from "next/navigation";
import { ensureDemoProject } from "@/lib/analysis/demoLoader";

export const dynamic = "force-dynamic";

/** Public demo entry: no GitHub login needed, read-only. */
export default async function DemoPage() {
  const projectId = await ensureDemoProject(false);
  redirect(`/projects/${projectId}`);
}
