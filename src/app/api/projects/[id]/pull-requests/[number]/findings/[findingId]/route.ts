import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { errorToResponse } from "@/lib/apiHelpers";
import { requireProjectAccess } from "@/lib/authz";

const ALLOWED = new Set(["open", "accepted", "dismissed", "fixed"]);

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string; number: string; findingId: string }> }
) {
  try {
    const { id, number: rawNumber, findingId } = await context.params;
    const access = await requireProjectAccess(id, "analysis:run");
    if (!access.ok) return access.response;
    const number = Number(rawNumber);
    if (!Number.isSafeInteger(number) || number <= 0) {
      return NextResponse.json({ error: { code: "INVALID_PR_NUMBER", message: "A valid pull request number is required." } }, { status: 400 });
    }
    const body = await req.json().catch(() => null) as { status?: string } | null;
    if (!body?.status || !ALLOWED.has(body.status)) {
      return NextResponse.json({ error: { code: "INVALID_FINDING_STATUS", message: "Status must be open, accepted, dismissed, or fixed." } }, { status: 400 });
    }
    const finding = await prisma.pullRequestImpactFinding.findFirst({
      where: { id: findingId, revision: { pullRequest: { projectId: id, number } } },
      select: { id: true },
    });
    if (!finding) {
      return NextResponse.json({ error: { code: "FINDING_NOT_FOUND", message: "Finding not found for this project's pull request." } }, { status: 404 });
    }
    const updated = await prisma.pullRequestImpactFinding.update({
      where: { id: finding.id }, data: { status: body.status },
      select: { id: true, status: true, updatedAt: true },
    });
    return NextResponse.json({ finding: updated });
  } catch (err) {
    return errorToResponse(err);
  }
}
