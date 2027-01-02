import { NextResponse } from "next/server";
import { ensureDemoProject } from "@/lib/analysis/demoLoader";
import { errorToResponse } from "@/lib/apiHelpers";
import { getAuthenticatedUser } from "@/lib/authz";

/** Public demo: anyone may open the pre-made TaskPulse demo, no login.
 *  Read-only — guests get viewer access to this one project only. */
export async function GET() {
  try {
    const projectId = await ensureDemoProject(false);
    return NextResponse.json({ projectId, publicDemo: true, readOnly: true });
  } catch (err) {
    return errorToResponse(err);
  }
}

export async function POST(req: Request) {
  try {
    const user = await getAuthenticatedUser();
    if (!user) {
      const projectId = await ensureDemoProject(false);
      return NextResponse.json({ projectId, publicDemo: true, readOnly: true });
    }
    let force = false;
    try {
      const body = (await req.json()) as { force?: boolean };
      force = Boolean(body?.force);
    } catch {
      // Optional body
    }
    const projectId = await ensureDemoProject(force, user.id);
    return NextResponse.json({ projectId });
  } catch (err) {
    return errorToResponse(err);
  }
}
