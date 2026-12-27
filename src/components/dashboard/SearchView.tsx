"use client";

import { useCallback, useEffect, useState } from "react";
import { Check, Copy, FileCode2, Loader2, Search, Terminal, Waypoints } from "lucide-react";

const focusRing =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--accent)]";

interface SearchHit {
  id: string;
  type: "file" | "symbol" | "endpoint" | "import" | "code";
  filePath: string;
  language: string;
  line?: number;
  title: string;
  subtitle: string;
  snippet?: string;
}

interface SearchFacets {
  languages: string[];
  folders: string[];
  extensions: string[];
}

const TYPE_STYLE: Record<SearchHit["type"], string> = {
  file: "bg-[var(--accent-subtle)] text-[var(--accent)]",
  symbol: "bg-[var(--bg-subtle)] text-[var(--text-primary)]",
  endpoint: "bg-[var(--accent-subtle)] text-[var(--accent)]",
  import: "bg-[var(--bg-subtle)] text-[var(--text-secondary)]",
  code: "bg-[var(--bg-subtle)] text-[var(--text-secondary)]",
};

export function SearchView({
  projectId,
  onOpenFile,
}: {
  projectId: string;
  onOpenFile: (path: string, line?: number) => void;
}) {
  const [query, setQuery] = useState("");
  const [scope, setScope] = useState("all");
  const [lang, setLang] = useState("");
  const [folder, setFolder] = useState("");
  const [ext, setExt] = useState("");
  const [symbolType, setSymbolType] = useState("");
  const [results, setResults] = useState<SearchHit[]>([]);
  const [total, setTotal] = useState(0);
  const [facets, setFacets] = useState<SearchFacets>({
    languages: [],
    folders: [],
    extensions: [],
  });
  const [loading, setLoading] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const runSearch = useCallback(async () => {
    setLoading(true);
    const qs = new URLSearchParams();
    if (query.trim()) qs.set("q", query.trim());
    if (scope !== "all") qs.set("scope", scope);
    if (lang) qs.set("lang", lang);
    if (folder) qs.set("folder", folder);
    if (ext) qs.set("ext", ext);
    if (symbolType) qs.set("symbolType", symbolType);

    try {
      const res = await fetch(`/api/projects/${projectId}/search?${qs.toString()}`);
      const data = (await res.json()) as {
        results?: SearchHit[];
        total?: number;
        facets?: SearchFacets;
      };
      setResults(data.results ?? []);
      setTotal(data.total ?? 0);
      if (data.facets) setFacets(data.facets);
      setHasSearched(Boolean(query.trim() || lang || folder || ext || symbolType));
    } finally {
      setLoading(false);
    }
  }, [projectId, query, scope, lang, folder, ext, symbolType]);

  // Debounced instant search (zero AI calls!)
  useEffect(() => {
    const timer = setTimeout(() => {
      runSearch();
    }, 180);
    return () => clearTimeout(timer);
  }, [runSearch]);

  function handleCopy(hit: SearchHit) {
    navigator.clipboard.writeText(hit.filePath).then(() => {
      setCopiedId(hit.id);
      setTimeout(() => setCopiedId(null), 1500);
    });
  }

  return (
    <div className="rl-view mx-auto w-full max-w-5xl space-y-8 px-4 py-8 sm:px-6 sm:py-10">
      <header className="px-1 pt-2 sm:px-2">
        <p className="rl-eyebrow text-[11px] font-semibold uppercase tracking-[0.18em] text-[var(--text-muted)]">Repository index</p>
        <h1 className="rl-display mt-3 text-4xl font-semibold tracking-tight text-[var(--text-primary)] sm:text-5xl">Smart Code Search</h1>
        <p className="mt-4 max-w-2xl text-sm leading-6 text-[var(--text-secondary)]">
          Instant deterministic search over files, symbols, API routes, imports, and code lines — no AI call required.
        </p>
      </header>

      {/* Search Input & Filters */}
      <div className="rl-panel space-y-4 rounded-3xl bg-[var(--bg-surface)]">
        <div className="relative">
          <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
          <input
            type="text"
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search files, functions, classes, /api/login, imports, or code text…"
            aria-label="Search the repository index"
            style={{ paddingLeft: "2.75rem" }}
            className="rl-input rounded-full"
          />
        </div>

        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
          <select
            value={scope}
            onChange={(e) => setScope(e.target.value)}
            aria-label="Search scope"
            className="rl-input min-w-0 rounded-full text-xs"
          >
            <option value="all">All scopes</option>
            <option value="files">Files &amp; paths</option>
            <option value="symbols">Symbols</option>
            <option value="endpoints">API endpoints</option>
            <option value="imports">Imports</option>
            <option value="code">Code text</option>
          </select>

          <select
            value={lang}
            onChange={(e) => setLang(e.target.value)}
            aria-label="Filter by language"
            className="rl-input min-w-0 rounded-full text-xs"
          >
            <option value="">All languages</option>
            {facets.languages.map((l) => (
              <option key={l} value={l}>
                {l}
              </option>
            ))}
          </select>

          <select
            value={folder}
            onChange={(e) => setFolder(e.target.value)}
            aria-label="Filter by folder"
            className="rl-input min-w-0 rounded-full text-xs"
          >
            <option value="">All folders</option>
            {facets.folders.map((f) => (
              <option key={f} value={f}>
                {f}
              </option>
            ))}
          </select>

          <select
            value={ext}
            onChange={(e) => setExt(e.target.value)}
            aria-label="Filter by extension"
            className="rl-input min-w-0 rounded-full text-xs"
          >
            <option value="">All extensions</option>
            {facets.extensions.map((e) => (
              <option key={e} value={e}>
                .{e}
              </option>
            ))}
          </select>

          <select
            value={symbolType}
            onChange={(e) => setSymbolType(e.target.value)}
            aria-label="Filter by symbol type"
            className="rl-input min-w-0 rounded-full text-xs"
          >
            <option value="">All symbol types</option>
            <option value="function">Function</option>
            <option value="class">Class</option>
            <option value="method">Method</option>
            <option value="component">Component</option>
            <option value="interface">Interface</option>
            <option value="type">Type</option>
            <option value="model">Model</option>
          </select>
        </div>
      </div>

      {/* Results */}
      {loading ? (
        <div className="rl-panel flex items-center justify-center gap-2.5 rounded-3xl bg-[var(--bg-surface)] text-sm text-[var(--text-muted)]">
          <Loader2 className="h-4 w-4 animate-spin text-[var(--accent)]" />
          Searching index…
        </div>
      ) : !hasSearched ? (
        <div className="rl-panel rounded-3xl bg-[var(--bg-surface)] text-center">
          <p className="text-base font-semibold text-[var(--text-primary)]">Search across the entire indexed repository</p>
          <p className="mt-2 text-sm leading-6 text-[var(--text-muted)]">
            Try searching <code className="font-mono">auth</code>, <code className="font-mono">/api/</code>, <code className="font-mono">Service</code>, or select a filter above.
          </p>
        </div>
      ) : results.length === 0 ? (
        <div className="rl-panel rounded-3xl bg-[var(--bg-surface)] text-center">
          <p className="text-base font-semibold text-[var(--text-primary)]">No matches found</p>
          <p className="mt-2 text-sm leading-6 text-[var(--text-muted)]">
            Try broadening your query or clearing one of the active filters.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          <p className="px-1 text-xs text-[var(--text-muted)]">
            Showing {results.length} of {total} result(s)
          </p>
          {results.map((hit) => (
            <div
              key={hit.id}
              className="rl-panel flex items-start justify-between gap-4 rounded-3xl bg-[var(--bg-surface)] transition-transform hover:-translate-y-0.5"
            >
              <button
                type="button"
                onClick={() => onOpenFile(hit.filePath, hit.line)}
                className={`min-w-0 flex-1 rounded-2xl text-left ${focusRing}`}
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wide ${TYPE_STYLE[hit.type]}`}
                  >
                    {hit.type === "endpoint" ? (
                      <Waypoints className="h-2.5 w-2.5" />
                    ) : hit.type === "code" ? (
                      <Terminal className="h-2.5 w-2.5" />
                    ) : (
                      <FileCode2 className="h-2.5 w-2.5" />
                    )}
                    {hit.type}
                  </span>
                  <span className="truncate font-mono text-[13px] font-semibold text-[var(--text-primary)]">
                    {hit.title}
                  </span>
                  <span className="rl-chip">{hit.language}</span>
                </div>
                <p className="mt-2 truncate font-mono text-[11px] text-[var(--text-muted)]">
                  {hit.subtitle}
                </p>
                {hit.snippet && (
                  <pre className="mt-3 overflow-x-auto rounded-2xl bg-[var(--bg-subtle)] px-4 py-3 font-mono text-[11px] leading-5 text-[var(--text-secondary)]">
                    {hit.snippet}
                  </pre>
                )}
              </button>
              <button
                type="button"
                onClick={() => handleCopy(hit)}
                title="Copy file path"
                aria-label="Copy file path"
                className="rl-chip shrink-0 justify-center"
              >
                {copiedId === hit.id ? (
                  <Check className="h-3.5 w-3.5 text-emerald-500" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
