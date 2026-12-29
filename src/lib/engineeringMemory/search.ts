export interface MemoryRecord {
  id: string; category: string; title: string; description: string;
  reasoning: string | null; status: string; confidence: string;
  sourceType: string; sourceRef: string | null; evidenceJson: string;
  filePathsJson: string; symbolsJson: string; relatedPr: number | null;
  revision: string | null; stale: boolean; createdAt: Date; verifiedAt: Date | null;
  staleStatus?: string; deletedAt?: Date | null;
}

export interface RankedMemory extends MemoryRecord {
  relevance: number;
  retrievalExplanation: string[];
  matchedFiles: string[];
  matchedSymbols: string[];
  matchedTerms: string[];
}

const tokenize = (value: string) =>
  value.toLowerCase().split(/[^a-z0-9_./-]+/).filter((t) => t.length > 1);

function parseList(json: string): string[] {
  try {
    const value = JSON.parse(json) as unknown;
    return Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [];
  } catch { return []; }
}

/**
 * Explainable hybrid retrieval: exact file-path match, exact symbol match,
 * keyword/BM25-style term scoring, category/status/staleness weighting.
 * This is NOT semantic/vector search and is never labelled as such.
 */
export function rankMemories(
  memories: MemoryRecord[],
  query: string,
  limit = 12,
  options?: { filePaths?: string[]; symbols?: string[]; acceptedOnly?: boolean }
): RankedMemory[] {
  const terms = [...new Set(tokenize(query))];
  const queryFiles = new Set([...(options?.filePaths ?? []), ...terms.filter((t) => t.includes("/"))]);
  const querySymbols = new Set((options?.symbols ?? []).map((s) => s.toLowerCase()));

  // Document frequencies for a simple IDF weighting.
  const docs = memories.map((m) =>
    [m.category, m.title, m.description, m.reasoning ?? "", m.sourceRef ?? ""].join(" ").toLowerCase());
  const df = new Map<string, number>();
  for (const term of terms) df.set(term, docs.filter((d) => d.includes(term)).length);

  return memories
    .filter((m) => !m.deletedAt)
    .filter((m) => !options?.acceptedOnly || (m.status === "accepted" && !m.stale && m.staleStatus !== "possibly_stale" && m.staleStatus !== "confirmed_stale"))
    .map((memory, index) => {
      const explanation: string[] = [];
      const files = parseList(memory.filePathsJson);
      const symbols = parseList(memory.symbolsJson);
      const matchedFiles = files.filter((f) => queryFiles.has(f) || queryFiles.has(f.toLowerCase()));
      const matchedSymbols = symbols.filter((s) => querySymbols.has(s.toLowerCase()) || terms.includes(s.toLowerCase()));
      let score = 0;
      if (matchedFiles.length) { score += matchedFiles.length * 10; explanation.push(`Exact file match: ${matchedFiles.join(", ")}`); }
      if (matchedSymbols.length) { score += matchedSymbols.length * 8; explanation.push(`Exact symbol match: ${matchedSymbols.join(", ")}`); }
      const title = memory.title.toLowerCase();
      const matchedTerms: string[] = [];
      for (const term of terms) {
        if (!docs[index].includes(term)) continue;
        matchedTerms.push(term);
        const idf = Math.log(1 + memories.length / (1 + (df.get(term) ?? 0)));
        score += (title.includes(term) ? 4 : 1) * (1 + idf);
      }
      if (matchedTerms.length) explanation.push(`Keyword match: ${matchedTerms.slice(0, 6).join(", ")}`);
      if (memory.status === "accepted") { score += 2; explanation.push("Accepted memory"); }
      if (memory.stale || memory.staleStatus === "possibly_stale") { score -= 3; explanation.push("Possibly stale — verify before relying on it"); }
      if (memory.confidence === "explicit") score += 1;
      return {
        ...memory,
        relevance: Math.round(score * 100) / 100,
        retrievalExplanation: explanation.length ? explanation : ["No direct match; shown by recency"],
        matchedFiles, matchedSymbols, matchedTerms,
      };
    })
    .filter((item) => !terms.length && !queryFiles.size && !querySymbols.size ? true : item.relevance > 0)
    .sort((a, b) => b.relevance - a.relevance || b.createdAt.getTime() - a.createdAt.getTime())
    .slice(0, Math.max(1, Math.min(limit, 30)));
}

export const MEMORY_CATEGORIES = [
  "decision", "convention", "rejected_approach", "historical_bug", "implementation_note",
  "api_contract", "database_constraint", "security_requirement", "performance_constraint",
  "deployment_rule", "testing_convention", "dependency_decision",
] as const;

export const MEMORY_TRANSITIONS: Record<string, string[]> = {
  proposed: ["under_review", "accepted", "rejected"],
  under_review: ["accepted", "rejected", "proposed"],
  accepted: ["superseded", "deprecated"],
  rejected: ["proposed"],
  superseded: [],
  deprecated: ["proposed"],
};

export function canTransition(from: string, to: string): boolean {
  return (MEMORY_TRANSITIONS[from] ?? []).includes(to);
}
