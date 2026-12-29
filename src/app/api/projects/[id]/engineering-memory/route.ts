import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { requireProjectAccess } from "@/lib/authz";
import { rankMemories, MEMORY_CATEGORIES } from "@/lib/engineeringMemory/search";
import { workspacePlan } from "@/lib/billing/entitlements";

const STATUSES = ["proposed", "under_review", "accepted", "rejected", "superseded", "deprecated"] as const;

const CreateSchema = z.object({
  category: z.enum(MEMORY_CATEGORIES),
  title: z.string().trim().min(1).max(180),
  description: z.string().trim().min(1).max(8000),
  reasoning: z.string().max(8000).optional(),
  confidence: z.enum(["explicit", "inferred"]).optional(),
  sourceRef: z.string().max(500).optional(),
  filePaths: z.array(z.string().max(500)).max(50).optional(),
  symbols: z.array(z.string().max(200)).max(50).optional(),
  evidence: z.array(z.string().max(1000)).max(30).optional(),
  relatedPr: z.number().int().positive().optional(),
  // Accepted on the wire for compatibility but deliberately ignored:
  // new memories always start as proposed and need a review action.
  status: z.string().optional(),
});

function serialize(m: Record<string, unknown> & { evidenceJson: string; filePathsJson: string; symbolsJson: string }) {
  return {
    ...m,
    evidence: JSON.parse(m.evidenceJson),
    filePaths: JSON.parse(m.filePathsJson),
    symbols: JSON.parse(m.symbolsJson),
  };
}

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const access = await requireProjectAccess(id);
  if (!access.ok) return access.response;
  const url = new URL(request.url);
  const q = (url.searchParams.get("q") ?? "").slice(0, 500);
  const category = url.searchParams.get("category");
  const status = url.searchParams.get("status");
  const limit = Math.max(1, Math.min(Number(url.searchParams.get("limit") ?? 100) || 100, 200));
  const where = {
    projectId: id, deletedAt: null,
    ...(category && (MEMORY_CATEGORIES as readonly string[]).includes(category) ? { category } : {}),
    ...(status && (STATUSES as readonly string[]).includes(status) ? { status } : {}),
  };
  const items = await prisma.engineeringMemory.findMany({ where, orderBy: { updatedAt: "desc" }, take: 300 });
  const ranked = q ? rankMemories(items, q, limit) : items.slice(0, limit);
  const counts = await prisma.engineeringMemory.groupBy({
    by: ["status"], where: { projectId: id, deletedAt: null }, _count: { _all: true },
  });
  return NextResponse.json({
    memories: ranked.map((m) => serialize(m as never)),
    counts: Object.fromEntries(counts.map((c) => [c.status, c._count._all])),
    retrieval: q ? "explainable hybrid: exact file/symbol + keyword (not semantic/vector)" : null,
  });
}

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const access = await requireProjectAccess(id, "memory:contribute");
  if (!access.ok) return access.response;
  const parsed = CreateSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: { code: "INVALID_MEMORY", message: "A title, description and valid category are required." } },
      { status: 400 }
    );
  }
  const body = parsed.data;
  const project = await prisma.project.findUnique({ where: { id }, select: { workspaceId: true } });
  if (project?.workspaceId) {
    const plan = await workspacePlan(project.workspaceId);
    const count = await prisma.engineeringMemory.count({ where: { project: { workspaceId: project.workspaceId }, deletedAt: null } });
    if (count >= plan.limits.memoryRecords)
      return NextResponse.json({ error: { code: "ENTITLEMENT_LIMIT", message: `${plan.name} plan allows ${plan.limits.memoryRecords} memory records. Upgrade for more.` } }, { status: 402 });
  }
  const memory = await prisma.$transaction(async (tx) => {
    const created = await tx.engineeringMemory.create({
      data: {
        projectId: id, category: body.category, title: body.title,
        description: body.description, reasoning: body.reasoning,
        status: "proposed", // never directly accepted
        confidence: body.confidence ?? "explicit",
        sourceType: "developer", sourceRef: body.sourceRef,
        filePathsJson: JSON.stringify(body.filePaths ?? []),
        symbolsJson: JSON.stringify(body.symbols ?? []),
        evidenceJson: JSON.stringify(body.evidence ?? []),
        relatedPr: body.relatedPr ?? null,
        authorId: access.user.id,
      },
    });
    await tx.engineeringMemoryEvent.create({
      data: {
        memoryId: created.id, projectId: id, actorId: access.user.id,
        eventType: "created", nextJson: JSON.stringify({ status: "proposed", title: created.title }),
      },
    });
    return created;
  });
  return NextResponse.json({ memory: serialize(memory as never) }, { status: 201 });
}
