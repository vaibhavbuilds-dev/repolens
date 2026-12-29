import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { requireProjectAccess } from "@/lib/authz";
import { rankMemories, MEMORY_CATEGORIES } from "@/lib/engineeringMemory/search";
import { checkRateLimit } from "@/lib/rateLimit";

const BodySchema = z.object({
  task: z.string().max(2000).optional(),
  filePaths: z.array(z.string().max(500)).max(30).optional(),
  symbols: z.array(z.string().max(200)).max(30).optional(),
  pullRequestNumber: z.number().int().positive().optional(),
  categories: z.array(z.enum(MEMORY_CATEGORIES)).max(12).optional(),
  limit: z.number().int().min(1).max(30).optional(),
});

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const access = await requireProjectAccess(id);
  if (!access.ok) return access.response;
  if (!checkRateLimit(`memory-context:${access.user.id}`, 60, 60_000)) {
    return NextResponse.json({ error: { code: "RATE_LIMITED", message: "Too many context requests." } }, { status: 429 });
  }
  const parsed = BodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: { code: "INVALID_CONTEXT_REQUEST", message: "Invalid context request." } }, { status: 400 });
  }
  const body = parsed.data;
  const query = [body.task ?? "", ...(body.filePaths ?? []), ...(body.symbols ?? [])].join(" ").slice(0, 3000);
  const items = await prisma.engineeringMemory.findMany({
    where: {
      projectId: id, deletedAt: null,
      ...(body.categories?.length ? { category: { in: body.categories } } : {}),
    },
    orderBy: { updatedAt: "desc" }, take: 500,
  });
  const excluded = items.filter(
    (m) => m.status !== "accepted" || m.stale || m.staleStatus === "possibly_stale" || m.staleStatus === "confirmed_stale"
  );
  const ranked = rankMemories(items, query, body.limit ?? 12, {
    filePaths: body.filePaths, symbols: body.symbols, acceptedOnly: true,
  });
  const contextChars = ranked.reduce((sum, m) => sum + m.title.length + m.description.length + (m.reasoning?.length ?? 0), 0);
  return NextResponse.json({
    context: ranked.map((m) => ({
      id: m.id, category: m.category, title: m.title, description: m.description,
      reasoning: m.reasoning, confidence: m.confidence, status: m.status,
      stale: m.stale, staleStatus: m.staleStatus ?? "current",
      source: { type: m.sourceType, reference: m.sourceRef },
      evidence: JSON.parse(m.evidenceJson),
      filePaths: JSON.parse(m.filePathsJson),
      symbols: JSON.parse(m.symbolsJson),
      relatedPr: m.relatedPr,
      relevance: m.relevance,
      retrievalExplanation: m.retrievalExplanation,
      matchedFiles: m.matchedFiles,
      matchedSymbols: m.matchedSymbols,
    })),
    meta: {
      retrieval: "explainable hybrid: exact file/symbol + keyword IDF (not semantic/vector search)",
      selected: ranked.length,
      excludedCount: excluded.length,
      excludedReasons: "Only accepted, current memories enter agent context; proposed/rejected/superseded/deprecated/stale are excluded.",
      approximateContextTokens: Math.ceil(contextChars / 4),
    },
  });
}
