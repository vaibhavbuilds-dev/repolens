"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft, GitPullRequest, Loader2, ShieldCheck,
  Search, ZoomIn, ZoomOut, Maximize, RotateCcw, ExternalLink,
} from "lucide-react";

type GraphNode = { id: string; label: string; path: string; kind: string; depth: number; confidence: string; detail: string };
type GraphEdge = { id: string; source: string; target: string; relation: string; confidence: string; evidence: string[]; line?: number | null };
type Finding = {
  id?: string; findingKey?: string; category?: string; title: string; severity: string;
  riskScore: number; confidence: string; status?: string; summary: string;
  filePath: string; symbolName?: string | null; startLine?: number | null;
  evidence: string[]; suggestedInvestigation?: string;
};
type Result = {
  pullRequest: {
    number: number; title: string; state: string; draft?: boolean; author?: string | null;
    htmlUrl?: string | null; base: { ref: string; sha: string }; head: { ref: string; sha: string };
  };
  revision: { id: string; baseSha: string; mergeBaseSha?: string | null; headSha: string };
  analysis: {
    summary: {
      changedFiles: number; changedSymbols: number; impactedFiles: number;
      directImpactedFiles?: number; transitiveImpactedFiles?: number;
      impactedTests: number; riskScore: number; impactLevel?: string;
      completeness?: string; findingsBySeverity: Record<string, number>;
    };
    fileChanges: Array<{
      path: string; previousPath?: string | null; status: string; category?: string;
      additions: number; deletions: number;
      symbolChanges: Array<{ name: string; kind: string; symbolKind: string; exported?: boolean; evidence: string }>;
    }>;
    paths: Array<{ changedPath: string; impactedPath: string; depth: number; confidence: string; evidence: string[]; chain?: string[] }>;
    tests: Array<{ path: string; changedPath: string; depth?: number; relevance?: string; confidence: string; evidence?: string[] }>;
    findings: Finding[];
    graph?: { nodes: GraphNode[]; edges: GraphEdge[] };
    executionPaths?: Array<{ id: string; steps: string[]; changedPath: string; confidence: string; evidence: string[]; complete: boolean; note: string }>;
    riskFactors?: string[];
    explanation?: string;
    limitations: string[];
  };
};
type PRListItem = {
  number: number; title: string; state: string; draft: boolean; author: string | null;
  htmlUrl: string | null; updatedAt: string | null; baseRef: string; headRef: string;
};
type Revision = {
  id: string; baseSha: string; mergeBaseSha?: string | null; headSha: string;
  status: string; createdAt: string;
  summary: Record<string, unknown>;
  findings: Array<{ findingKey: string; title: string; severity: string }>;
};

const TABS = ["Overview", "Changed Files", "Blast Radius", "Execution Paths", "Test Impact", "Architecture", "Findings", "History"] as const;
type Tab = (typeof TABS)[number];

const NODE_COLORS: Record<string, string> = {
  changed_file: "#f59e0b",
  changed_symbol: "#ef4444",
  impacted_file: "#3b82f6",
  test: "#22c55e",
};

function shortPath(path: string) {
  return path.length > 52 ? `…${path.slice(-51)}` : path;
}

export function PullRequestImpactView({ projectId }: { projectId: string }) {
  const [number, setNumber] = useState("");
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [tab, setTab] = useState<Tab>("Overview");
  const [prList, setPrList] = useState<PRListItem[]>([]);
  const [prListError, setPrListError] = useState("");
  const [prSearch, setPrSearch] = useState("");
  const [prState, setPrState] = useState("open");
  const [history, setHistory] = useState<Revision[]>([]);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/projects/${projectId}/pull-requests?state=${prState}`)
      .then(async (r) => {
        const data = await r.json();
        if (!r.ok) throw new Error(data.error?.message ?? "Could not list pull requests.");
        if (!cancelled) { setPrList(data.pullRequests ?? []); setPrListError(""); }
      })
      .catch((err) => { if (!cancelled) setPrListError(err instanceof Error ? err.message : "Could not list pull requests."); });
    return () => { cancelled = true; };
  }, [projectId, prState]);

  async function analyzeNumber(prNumber: string) {
    if (loading || !/^\d+$/.test(prNumber) || Number(prNumber) <= 0) return;
    setNumber(prNumber);
    setLoading(true);
    setError("");
    setResult(null);
    setElapsed(0);
    const started = Date.now();
    timerRef.current = setInterval(() => setElapsed(Math.round((Date.now() - started) / 1000)), 1000);
    try {
      const response = await fetch(`/api/projects/${projectId}/pull-requests/${prNumber}/analyze`, { method: "POST" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error?.message ?? "Pull request analysis failed.");
      setResult(data as Result);
      setTab("Blast Radius");
      const hist = await fetch(`/api/projects/${projectId}/pull-requests/${prNumber}/analyze`);
      if (hist.ok) {
        const histData = await hist.json();
        setHistory(histData.revisions ?? []);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to analyze this pull request.");
    } finally {
      if (timerRef.current) clearInterval(timerRef.current);
      setLoading(false);
    }
  }

  const filteredPRs = prList.filter((pr) =>
    !prSearch || `${pr.number} ${pr.title} ${pr.author ?? ""}`.toLowerCase().includes(prSearch.toLowerCase())
  );
  const summary = result?.analysis.summary;

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-5 sm:p-8">
      <div className="flex items-center gap-3">
        <Link href={`/projects/${projectId}`} className="rounded-lg border border-[var(--border-default)] p-2 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]" aria-label="Back to project"><ArrowLeft className="h-4 w-4" /></Link>
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-blue-500">RepoLens Intelligence</p>
          <h1 className="text-2xl font-semibold">PR Impact Intelligence</h1>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">Understand changed symbols, downstream impact, affected tests, and evidence-backed risk.</p>
        </div>
      </div>

      <section className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5" aria-label="Select a pull request">
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="text-sm font-semibold">Select a pull request</h2>
          <div className="ml-auto flex gap-2" role="group" aria-label="Pull request state filter">
            {["open", "closed", "all"].map((state) => (
              <button key={state} onClick={() => setPrState(state)} aria-pressed={prState === state}
                className={`rounded-full px-3 py-1 text-xs capitalize ${prState === state ? "bg-blue-600 text-white" : "border border-[var(--border-default)]"}`}>{state}</button>
            ))}
          </div>
        </div>
        <label className="mt-3 block text-sm">
          <span className="sr-only">Search pull requests by number, title or author</span>
          <span className="flex items-center gap-2 rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] px-3 py-2">
            <Search className="h-4 w-4 text-[var(--text-muted)]" />
            <input value={prSearch} onChange={(e) => setPrSearch(e.target.value)} placeholder="Search by number, title or author"
              className="w-full bg-transparent text-sm outline-none" />
          </span>
        </label>
        {prListError && <p role="alert" className="mt-3 text-sm text-red-600">{prListError} You can still enter a PR number below.</p>}
        <ul className="mt-3 max-h-64 space-y-2 overflow-y-auto">
          {filteredPRs.map((pr) => (
            <li key={pr.number}>
              <button onClick={() => analyzeNumber(String(pr.number))} disabled={loading}
                className="flex w-full flex-wrap items-center gap-2 rounded-xl border border-[var(--border-default)] p-3 text-left hover:bg-[var(--bg-hover)] disabled:opacity-50">
                <GitPullRequest className="h-4 w-4 shrink-0 text-blue-500" />
                <span className="font-mono text-xs">#{pr.number}</span>
                <span className="min-w-0 flex-1 truncate text-sm font-medium">{pr.title}</span>
                {pr.draft && <span className="rounded bg-[var(--bg-subtle)] px-2 py-0.5 text-xs">draft</span>}
                <span className="text-xs text-[var(--text-muted)]">{pr.author ?? ""} · {pr.baseRef} ← {pr.headRef}</span>
              </button>
            </li>
          ))}
          {filteredPRs.length === 0 && !prListError && <li className="text-sm text-[var(--text-muted)]">No {prState} pull requests found for this repository.</li>}
        </ul>
        <form onSubmit={(e) => { e.preventDefault(); analyzeNumber(number); }} className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-end">
          <label className="flex-1 text-sm font-medium">Or enter a GitHub pull request number
            <input value={number} onChange={(e) => setNumber(e.target.value)} inputMode="numeric" placeholder="e.g. 42"
              className="mt-2 block w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] px-3 py-2.5 text-sm outline-none focus:border-blue-500" />
          </label>
          <button disabled={loading || !/^\d+$/.test(number) || Number(number) <= 0}
            className="inline-flex items-center justify-center gap-2 rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-blue-500 disabled:opacity-50">
            {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <GitPullRequest className="h-4 w-4" />}
            {loading ? `Analyzing… ${elapsed}s` : "Analyze pull request"}
          </button>
        </form>
        {loading && (
          <div className="mt-3 text-xs text-[var(--text-muted)]" aria-live="polite">
            Server pipeline: fetching PR metadata → resolving merge-base → collecting changed files → analysing symbols → traversing impact → identifying tests → generating findings.
            Exact stage is not streamed, so no percentage is shown.
          </div>
        )}
      </section>
      {error && <div role="alert" className="rounded-xl border border-red-500/30 bg-red-500/5 p-4 text-sm text-red-600">{error}</div>}

      {result && summary && (
        <>
          <div className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-lg font-semibold">#{result.pullRequest.number} · {result.pullRequest.title}</h2>
                <div className="mt-2 flex flex-wrap gap-3 text-sm">
                  <a className="text-blue-500 underline" href={`/projects/${projectId}/verification?pr=${result.pullRequest.number}`}>Verify this change</a>
                  <a className="text-blue-500 underline" href={`/projects/${projectId}/engineering-memory`}>Engineering memories</a>
                </div>
                <p className="mt-1 text-xs text-[var(--text-muted)]">
                  {result.pullRequest.base.ref} ← {result.pullRequest.head.ref}
                  {result.pullRequest.author ? ` · by ${result.pullRequest.author}` : ""}
                  {result.pullRequest.draft ? " · draft" : ""} · {result.pullRequest.state}
                </p>
                {result.pullRequest.htmlUrl && (
                  <a href={result.pullRequest.htmlUrl} target="_blank" rel="noreferrer" className="mt-1 inline-flex items-center gap-1 text-xs text-blue-500 hover:underline">
                    Open on GitHub <ExternalLink className="h-3 w-3" />
                  </a>
                )}
              </div>
              <span className="rounded-full bg-emerald-500/10 px-3 py-1 text-xs font-medium text-emerald-600">
                <ShieldCheck className="mr-1 inline h-3.5 w-3.5" />Revision pinned
              </span>
            </div>
            <div className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-5">
              {[
                ["Changed files", summary.changedFiles],
                ["Changed symbols", summary.changedSymbols],
                ["Impacted files", summary.impactedFiles],
                ["Affected tests", summary.impactedTests],
                ["Risk score", `${summary.riskScore}/100`],
              ].map(([label, value]) => (
                <div key={label} className="rounded-xl bg-[var(--bg-subtle)] p-3">
                  <p className="text-xs text-[var(--text-muted)]">{label}</p>
                  <p className="mt-1 text-2xl font-semibold tabular-nums">{value}</p>
                </div>
              ))}
            </div>
            <div className="mt-4 flex flex-wrap gap-2">
              <span className="rounded-full border border-[var(--border-default)] px-3 py-1 text-xs capitalize">Impact: {summary.impactLevel ?? "not analysed"}</span>
              <span className="rounded-full border border-[var(--border-default)] px-3 py-1 text-xs capitalize">Completeness: {summary.completeness ?? "partial"}</span>
              {Object.entries(summary.findingsBySeverity).map(([level, count]) => (
                <span key={level} className="rounded-full border border-[var(--border-default)] px-3 py-1 text-xs capitalize">{level}: {count}</span>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap gap-2" role="tablist" aria-label="PR impact sections">
            {TABS.map((name) => (
              <button key={name} role="tab" aria-selected={tab === name} onClick={() => setTab(name)}
                className={`rounded-full px-4 py-2 text-sm ${tab === name ? "bg-blue-600 font-semibold text-white" : "border border-[var(--border-default)] hover:bg-[var(--bg-hover)]"}`}>
                {name}
              </button>
            ))}
          </div>

          {tab === "Overview" && <OverviewTab result={result} />}
          {tab === "Changed Files" && <ChangedFilesTab result={result} />}
          {tab === "Blast Radius" && <BlastRadiusTab result={result} />}
          {tab === "Execution Paths" && <ExecutionPathsTab result={result} />}
          {tab === "Test Impact" && <TestImpactTab result={result} />}
          {tab === "Architecture" && <ArchitectureTab result={result} />}
          {tab === "Findings" && <FindingsTab result={result} projectId={projectId} />}
          {tab === "History" && <HistoryTab history={history} />}

          {result.analysis.limitations.length > 0 && (
            <details className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4">
              <summary className="cursor-pointer text-sm font-medium text-[var(--text-secondary)]">
                What this analysis could not check ({result.analysis.limitations.length})
              </summary>
              <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-[var(--text-secondary)]">
                {result.analysis.limitations.map((item) => <li key={item}>{item}</li>)}
              </ul>
            </details>
          )}
          <p className="break-all text-xs text-[var(--text-muted)]">
            Base: {result.revision.baseSha} · Merge-base: {result.revision.mergeBaseSha ?? "not recorded"} · Head: {result.revision.headSha}
          </p>
        </>
      )}
    </div>
  );
}

function OverviewTab({ result }: { result: Result }) {
  const top = [...result.analysis.findings].sort((a, b) => b.riskScore - a.riskScore).slice(0, 5);
  return (
    <section className="space-y-4">
      {result.analysis.explanation && (
        <div className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5">
          <h2 className="font-semibold">What should I pay attention to?</h2>
          <p className="mt-2 text-sm leading-6 text-[var(--text-secondary)]">{result.analysis.explanation}</p>
        </div>
      )}
      {(result.analysis.riskFactors?.length ?? 0) > 0 && (
        <div className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5">
          <h2 className="font-semibold">Why this risk score?</h2>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-[var(--text-secondary)]">
            {result.analysis.riskFactors!.map((factor) => <li key={factor}>{factor}</li>)}
          </ul>
        </div>
      )}
      <div className="space-y-3">
        <h2 className="text-lg font-semibold">Top findings</h2>
        {top.length ? top.map((finding) => <FindingCard key={finding.findingKey ?? finding.title} finding={finding} />)
          : <p className="rounded-xl border border-[var(--border-default)] p-4 text-sm text-[var(--text-secondary)]">No findings were produced from the available evidence. That is not proof the change is safe.</p>}
      </div>
    </section>
  );
}

function ChangedFilesTab({ result }: { result: Result }) {
  const [query, setQuery] = useState("");
  const files = result.analysis.fileChanges.filter((f) => !query || f.path.toLowerCase().includes(query.toLowerCase()));
  return (
    <section className="space-y-3">
      <label className="block text-sm">
        <span className="sr-only">Filter changed files</span>
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Filter changed files…"
          className="w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] px-3 py-2.5 text-sm outline-none focus:border-blue-500" />
      </label>
      {files.map((file) => (
        <article key={file.path} className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4">
          <div className="flex flex-wrap justify-between gap-2">
            <span className="break-all font-mono text-sm">{file.previousPath ? `${file.previousPath} → ` : ""}{file.path}</span>
            <span className="text-xs text-[var(--text-muted)]">{file.status} · {file.category ?? "unknown"} · +{file.additions} / -{file.deletions}</span>
          </div>
          {file.symbolChanges.length > 0 ? (
            <ul className="mt-3 space-y-2">
              {file.symbolChanges.map((symbol) => (
                <li key={symbol.name + symbol.kind} className="text-sm">
                  <span className="mr-2 rounded bg-[var(--bg-subtle)] px-2 py-0.5 text-xs">{symbol.kind}</span>
                  <span className="font-medium">{symbol.symbolKind} {symbol.name}{symbol.exported ? " (exported)" : ""}</span>
                  <p className="mt-1 text-xs text-[var(--text-muted)]">{symbol.evidence}</p>
                </li>
              ))}
            </ul>
          ) : <p className="mt-2 text-xs text-[var(--text-muted)]">No symbol-level change detected (file-level change only, or unsupported language).</p>}
        </article>
      ))}
      {files.length === 0 && <p className="text-sm text-[var(--text-muted)]">No changed files match the filter.</p>}
    </section>
  );
}

function BlastRadiusTab({ result }: { result: Result }) {
  const graph = result.analysis.graph ?? { nodes: [], edges: [] };
  const [mode, setMode] = useState<"all" | "direct" | "transitive">("all");
  const [verifiedOnly, setVerifiedOnly] = useState(false);
  const [query, setQuery] = useState("");
  const [selectedNode, setSelectedNode] = useState<GraphNode | null>(null);
  const [selectedEdge, setSelectedEdge] = useState<GraphEdge | null>(null);
  const [hovered, setHovered] = useState<string | null>(null);
  const [showTests, setShowTests] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const dragRef = useRef<{ x: number; y: number; panX: number; panY: number } | null>(null);

  const testCount = graph.nodes.filter((node) => node.kind === "test").length;
  // With many tests the outer ring becomes unreadable, so tests start collapsed
  // (count stays visible, one click shows them all; searching also reveals them).
  const testsCollapsed = testCount > 18 && !showTests && !query;
  const visibleNodes = useMemo(() => graph.nodes.filter((node) => {
    if (mode === "direct" && node.depth > 1) return false;
    if (mode === "transitive" && node.kind === "impacted_file" && node.depth < 2) return false;
    if (verifiedOnly && node.confidence !== "verified") return false;
    if (testsCollapsed && node.kind === "test") return false;
    if (query && !`${node.label} ${node.path}`.toLowerCase().includes(query.toLowerCase())) return false;
    return true;
  }).slice(0, 160), [graph.nodes, mode, verifiedOnly, query, testsCollapsed]);
  const visibleIds = new Set(visibleNodes.map((n) => n.id));
  const visibleEdges = graph.edges.filter((e) =>
    visibleIds.has(e.source) && visibleIds.has(e.target) && (!verifiedOnly || e.confidence === "verified"));

  // Radial rings: changed files in the centre, then direct impact, then
  // transitive impact, tests on the outer ring. The old column layout squeezed
  // 65 nodes into a tall strip that shrank to unreadable size when fitted.
  const RING_RADII = [0, 190, 305, 400];
  const ringOf = (node: GraphNode) =>
    node.kind === "changed_file" || node.kind === "changed_symbol" ? 0
    : node.kind === "test" ? 3
    : node.depth <= 1 ? 1 : node.depth === 2 ? 2 : 3;
  const ringCounts = [0, 0, 0, 0];
  for (const node of visibleNodes) ringCounts[ringOf(node)]++;
  const positions = useMemo(() => {
    const byRing = new Map<number, GraphNode[]>();
    for (const node of visibleNodes) {
      const ring = ringOf(node);
      byRing.set(ring, [...(byRing.get(ring) ?? []), node]);
    }
    const pos = new Map<string, { x: number; y: number; ring: number }>();
    for (const [ring, nodes] of byRing) {
      const radius = ring === 0 ? (nodes.length > 1 ? 62 : 0) : RING_RADII[ring];
      nodes.forEach((node, i) => {
        const angle = (i / Math.max(nodes.length, 1)) * Math.PI * 2 - Math.PI / 2 + ring * 0.35;
        pos.set(node.id, {
          x: 560 + Math.cos(angle) * radius,
          y: 440 + Math.sin(angle) * radius,
          ring,
        });
      });
    }
    return pos;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visibleNodes]);
  const connected = new Set<string>();
  if (hovered || selectedNode) {
    const focus = hovered ?? selectedNode!.id;
    connected.add(focus);
    for (const e of visibleEdges) {
      if (e.source === focus) connected.add(e.target);
      if (e.target === focus) connected.add(e.source);
    }
  }

  if (graph.nodes.length === 0) {
    return <p className="rounded-xl border border-[var(--border-default)] p-4 text-sm text-[var(--text-secondary)]">
      No graph data in this stored analysis. Re-analyse the PR to build the blast radius.
    </p>;
  }

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        {(["all", "direct", "transitive"] as const).map((m) => (
          <button key={m} onClick={() => setMode(m)} aria-pressed={mode === m}
            className={`rounded-full px-3 py-1.5 text-xs capitalize ${mode === m ? "bg-blue-600 text-white" : "border border-[var(--border-default)]"}`}>
            {m === "all" ? "All impact" : m === "direct" ? "Direct only" : "Transitive"}
          </button>
        ))}
        <button onClick={() => setVerifiedOnly(!verifiedOnly)} aria-pressed={verifiedOnly}
          className={`rounded-full px-3 py-1.5 text-xs ${verifiedOnly ? "bg-blue-600 text-white" : "border border-[var(--border-default)]"}`}>
          Verified only
        </button>
        {testCount > 18 && (
          <button onClick={() => setShowTests(!showTests)} aria-pressed={showTests}
            className={`rounded-full px-3 py-1.5 text-xs ${showTests ? "bg-blue-600 text-white" : "border border-[var(--border-default)]"}`}>
            {showTests ? `Hide ${testCount} tests` : `Show ${testCount} tests`}
          </button>
        )}
        <label className="flex items-center gap-2 rounded-full border border-[var(--border-default)] px-3 py-1.5 text-xs">
          <Search className="h-3.5 w-3.5" />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search nodes"
            aria-label="Search graph nodes" className="w-28 bg-transparent outline-none" />
        </label>
        <div className="ml-auto flex gap-1">
          <button aria-label="Zoom in" onClick={() => setZoom(Math.min(2.5, zoom * 1.2))} className="rounded-lg border border-[var(--border-default)] p-2"><ZoomIn className="h-4 w-4" /></button>
          <button aria-label="Zoom out" onClick={() => setZoom(Math.max(0.4, zoom / 1.2))} className="rounded-lg border border-[var(--border-default)] p-2"><ZoomOut className="h-4 w-4" /></button>
          <button aria-label="Fit to view" onClick={() => { setZoom(1); setPan({ x: 0, y: 0 }); }} className="rounded-lg border border-[var(--border-default)] p-2"><Maximize className="h-4 w-4" /></button>
          <button aria-label="Reset graph" onClick={() => { setZoom(1); setPan({ x: 0, y: 0 }); setSelectedNode(null); setSelectedEdge(null); setQuery(""); setMode("all"); setVerifiedOnly(false); setShowTests(false); }} className="rounded-lg border border-[var(--border-default)] p-2"><RotateCcw className="h-4 w-4" /></button>
        </div>
      </div>
      <p className="text-xs text-[var(--text-muted)]">
        Amber = changed file · red = changed symbol · blue = impacted file · green = test.
        Solid line = verified relationship · dashed line = inferred/possible. Drag to pan, click a node or line for evidence.
        Showing {visibleNodes.length} of {graph.nodes.length} nodes{testsCollapsed ? ` (${testCount} tests collapsed — use “Show ${testCount} tests”)` : ""}. Centre = changed, rings = direct impact, transitive impact, tests.
      </p>
      <div className="grid gap-4 lg:grid-cols-[1fr_320px]">
        <div className="overflow-hidden rounded-2xl border border-[var(--border-default)] bg-[#0a0b10]">
          <svg viewBox="0 0 1120 880" className="h-[640px] w-full cursor-grab touch-none"
            role="img" aria-label="Blast radius graph of changed and impacted files"
            onPointerDown={(e) => { dragRef.current = { x: e.clientX, y: e.clientY, panX: pan.x, panY: pan.y }; }}
            onPointerMove={(e) => {
              if (!dragRef.current) return;
              setPan({ x: dragRef.current.panX + (e.clientX - dragRef.current.x), y: dragRef.current.panY + (e.clientY - dragRef.current.y) });
            }}
            onPointerUp={() => { dragRef.current = null; }}
            onPointerLeave={() => { dragRef.current = null; setHovered(null); }}>
            <g transform={`translate(${pan.x} ${pan.y}) scale(${zoom})`}>
              {RING_RADII.slice(1).map((radius, i) => (
                <g key={radius}>
                  <circle cx={560} cy={440} r={radius} fill="none" stroke="#ffffff" strokeOpacity={0.07} strokeDasharray="3 6" />
                  <text x={560} y={440 - radius - 8} textAnchor="middle" fill="#94a3b8" fontSize={12}>
                    {["Direct impact", "Transitive impact", "Tests / far impact"][i]} ({ringCounts[i + 1]})
                  </text>
                </g>
              ))}
              {visibleEdges.map((edge) => {
                const a = positions.get(edge.source); const b = positions.get(edge.target);
                if (!a || !b) return null;
                const dim = connected.size > 0 && !(connected.has(edge.source) && connected.has(edge.target));
                return (
                  <line key={edge.id} x1={a.x} y1={a.y} x2={b.x} y2={b.y}
                    stroke={selectedEdge?.id === edge.id ? "#f59e0b" : "#3b82f6"}
                    strokeWidth={selectedEdge?.id === edge.id ? 3 : 1.5}
                    strokeDasharray={edge.confidence === "verified" ? undefined : "6 5"}
                    opacity={dim ? 0.12 : 0.75}
                    className="cursor-pointer"
                    onClick={() => { setSelectedEdge(edge); setSelectedNode(null); }}>
                    <title>{`${edge.source} ${edge.relation} ${edge.target} (${edge.confidence})`}</title>
                  </line>
                );
              })}
              {visibleNodes.map((node) => {
                const pos = positions.get(node.id)!;
                const dim = connected.size > 0 && !connected.has(node.id);
                return (
                  <g key={node.id} transform={`translate(${pos.x} ${pos.y})`} opacity={dim ? 0.25 : 1}
                    className="cursor-pointer"
                    onMouseEnter={() => setHovered(node.id)}
                    onMouseLeave={() => setHovered(null)}
                    onClick={() => { setSelectedNode(node); setSelectedEdge(null); }}>
                    <circle r={pos.ring === 0 ? 16 : pos.ring === 1 ? 13 : pos.ring === 2 ? 11 : 9} fill={NODE_COLORS[node.kind] ?? "#64748b"}
                      stroke={selectedNode?.id === node.id || hovered === node.id ? "#fff" : "none"} strokeWidth={2.5} />
                    {(pos.ring <= 1 || ringCounts[pos.ring] <= 26 || hovered === node.id || selectedNode?.id === node.id || Boolean(query)) && (
                      <text x={pos.x >= 560 ? 20 : -20} y={5} textAnchor={pos.x >= 560 ? "start" : "end"}
                        fill="#e5e7eb" fontSize={pos.ring <= 1 ? 14 : 12.5} fontWeight={pos.ring === 0 ? 600 : 400}
                        style={{ paintOrder: "stroke", stroke: "#0a0b10", strokeWidth: 3 }}>
                        {node.label}
                      </text>
                    )}
                    <title>{`${node.path} — ${node.detail}`}</title>
                  </g>
                );
              })}
            </g>
          </svg>
        </div>
        <aside className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4" aria-live="polite">
          {selectedNode ? (
            <>
              <h3 className="break-all font-mono text-sm font-semibold">{selectedNode.path}</h3>
              <p className="mt-1 text-xs capitalize text-[var(--text-muted)]">{selectedNode.kind.replace(/_/g, " ")} · depth {selectedNode.depth} · {selectedNode.confidence}</p>
              <p className="mt-2 text-sm text-[var(--text-secondary)]">{selectedNode.detail}</p>
              <p className="mt-2 text-xs text-[var(--text-muted)]">Open this file in the project File Explorer to inspect the source.</p>
            </>
          ) : selectedEdge ? (
            <>
              <h3 className="text-sm font-semibold">Relationship: {selectedEdge.relation}</h3>
              <p className="mt-1 break-all font-mono text-xs">{selectedEdge.source.replace(/^file:/, "")} → {selectedEdge.target.replace(/^file:/, "")}</p>
              <p className="mt-1 text-xs capitalize text-[var(--text-muted)]">Confidence: {selectedEdge.confidence}{selectedEdge.line ? ` · line ${selectedEdge.line}` : ""}</p>
              <ul className="mt-2 list-disc space-y-1 pl-5 text-xs text-[var(--text-secondary)]">
                {selectedEdge.evidence.map((item) => <li key={item}>{item}</li>)}
              </ul>
            </>
          ) : (
            <p className="text-sm text-[var(--text-muted)]">Select a node or a connection to inspect its evidence. Keyboard users can use the node list below.</p>
          )}
          <div className="mt-4 max-h-56 space-y-1 overflow-y-auto">
            {visibleNodes.slice(0, 60).map((node) => (
              <button key={node.id} onClick={() => { setSelectedNode(node); setSelectedEdge(null); }}
                className="block w-full truncate rounded-lg px-2 py-1.5 text-left font-mono text-xs hover:bg-[var(--bg-hover)]">
                <span className="mr-2 inline-block h-2 w-2 rounded-full" style={{ background: NODE_COLORS[node.kind] ?? "#64748b" }} />
                {shortPath(node.path)}
              </button>
            ))}
          </div>
        </aside>
      </div>
    </section>
  );
}

function ExecutionPathsTab({ result }: { result: Result }) {
  const paths = result.analysis.executionPaths ?? [];
  if (!paths.length) return <p className="rounded-xl border border-[var(--border-default)] p-4 text-sm text-[var(--text-secondary)]">No execution path could be established from the indexed relationships. Dependency chains are shown in Blast Radius instead.</p>;
  return (
    <section className="space-y-3">
      {paths.map((path) => (
        <article key={path.id} className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4">
          <div className="flex flex-wrap gap-2 text-xs">
            <span className={`rounded-full px-2 py-0.5 ${path.complete ? "bg-emerald-500/10 text-emerald-600" : "bg-amber-500/10 text-amber-600"}`}>
              {path.complete ? "Entry reached" : "Partial path"}
            </span>
            <span className="rounded-full border border-[var(--border-default)] px-2 py-0.5 capitalize">{path.confidence}</span>
          </div>
          <ol className="mt-3 space-y-1">
            {path.steps.map((step, i) => (
              <li key={step + i} className="break-all font-mono text-xs">
                <span className="mr-2 text-[var(--text-muted)]">{i + 1}.</span>{step}
                {i < path.steps.length - 1 && <span className="ml-2 text-blue-500">↓ depends on</span>}
              </li>
            ))}
          </ol>
          <p className="mt-2 text-xs text-[var(--text-muted)]">{path.note}</p>
          <ul className="mt-1 list-disc pl-5 text-xs text-[var(--text-muted)]">
            {path.evidence.map((item) => <li key={item}>{item}</li>)}
          </ul>
        </article>
      ))}
    </section>
  );
}

function TestImpactTab({ result }: { result: Result }) {
  return (
    <section className="space-y-3">
      <p className="text-sm text-[var(--text-secondary)]">
        These tests were <strong>discovered</strong> through dependency relationships. They were not executed by RepoLens,
        so no pass/fail status is shown.
      </p>
      {result.analysis.tests.length ? result.analysis.tests.map((test) => (
        <article key={test.path + test.changedPath} className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4">
          <p className="break-all font-mono text-sm">{test.path}</p>
          <p className="mt-1 text-xs capitalize text-[var(--text-muted)]">
            {(test.relevance ?? "potentially_relevant").replace(/_/g, " ")} · {test.confidence} · affected by {test.changedPath}
          </p>
          {(test.evidence?.length ?? 0) > 0 && (
            <ul className="mt-2 list-disc pl-5 text-xs text-[var(--text-muted)]">
              {test.evidence!.map((item) => <li key={item}>{item}</li>)}
            </ul>
          )}
        </article>
      )) : <p className="rounded-xl border border-[var(--border-default)] p-4 text-sm text-[var(--text-secondary)]">No related test was identified in the indexed graph. This does not prove no test exists.</p>}
    </section>
  );
}

function ArchitectureTab({ result }: { result: Result }) {
  const arch = result.analysis.findings.filter((f) =>
    ["architecture", "api_contract", "database", "configuration", "dependency", "public_interface"].includes(f.category ?? ""));
  const categories = result.analysis.fileChanges.reduce<Record<string, number>>((acc, f) => {
    const key = f.category ?? "unknown"; acc[key] = (acc[key] ?? 0) + 1; return acc;
  }, {});
  return (
    <section className="space-y-4">
      <div className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5">
        <h2 className="font-semibold">Changed file categories</h2>
        <div className="mt-3 flex flex-wrap gap-2">
          {Object.entries(categories).map(([name, count]) => (
            <span key={name} className="rounded-full border border-[var(--border-default)] px-3 py-1 text-xs capitalize">{name.replace(/_/g, " ")}: {count}</span>
          ))}
        </div>
        <p className="mt-3 text-xs text-[var(--text-muted)]">
          Architecture findings below come from explicit rules (exported symbols, endpoints, schema/config/manifest files, dependency cycles).
          No architectural rule was invented by AI.
        </p>
      </div>
      {arch.length ? arch.map((finding) => <FindingCard key={finding.findingKey ?? finding.title} finding={finding} />)
        : <p className="rounded-xl border border-[var(--border-default)] p-4 text-sm text-[var(--text-secondary)]">No architecture, API, database, configuration or dependency finding was produced by the supported rules.</p>}
    </section>
  );
}

function FindingCard({ finding }: { finding: Finding }) {
  return (
    <article className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4">
      <div className="flex flex-wrap items-center gap-2">
        <span className="rounded bg-amber-500/10 px-2 py-1 text-xs font-semibold uppercase text-amber-600">{finding.severity}</span>
        <span className="text-xs capitalize text-[var(--text-muted)]">
          {(finding.category ?? "symbol_change").replace(/_/g, " ")} · Risk {finding.riskScore}/100 · {finding.confidence}
          {finding.status ? ` · ${finding.status}` : ""}
        </span>
      </div>
      <h3 className="mt-2 font-semibold">{finding.title}</h3>
      <p className="mt-1 text-sm text-[var(--text-secondary)]">{finding.summary}</p>
      <p className="mt-2 break-all font-mono text-xs text-blue-500">
        {finding.filePath}{finding.symbolName ? ` · ${finding.symbolName}` : ""}{finding.startLine ? `:${finding.startLine}` : ""}
      </p>
      <ul className="mt-2 list-disc pl-5 text-xs text-[var(--text-muted)]">
        {finding.evidence.map((item) => <li key={item}>{item}</li>)}
      </ul>
      {finding.suggestedInvestigation && (
        <p className="mt-2 text-xs text-[var(--text-secondary)]"><strong>Inspect next:</strong> {finding.suggestedInvestigation}</p>
      )}
    </article>
  );
}

function FindingsTab({ result, projectId }: { result: Result; projectId: string }) {
  const [query, setQuery] = useState("");
  const [severity, setSeverity] = useState("all");
  const [confidence, setConfidence] = useState("all");
  const [statuses, setStatuses] = useState<Record<string, string>>({});
  const [message, setMessage] = useState("");

  async function updateStatus(finding: Finding, status: string) {
    if (!finding.id) { setMessage("Re-analyse to enable finding review actions."); return; }
    const response = await fetch(
      `/api/projects/${projectId}/pull-requests/${result.pullRequest.number}/findings/${finding.id}`,
      { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ status }) }
    );
    if (response.ok) {
      setStatuses((prev) => ({ ...prev, [finding.id!]: status }));
      setMessage(`Finding marked ${status}. Evidence is kept.`);
    } else {
      setMessage("Could not update finding status.");
    }
  }

  const findings = result.analysis.findings.filter((f) =>
    (severity === "all" || f.severity === severity) &&
    (confidence === "all" || f.confidence === confidence) &&
    (!query || `${f.title} ${f.filePath} ${f.symbolName ?? ""}`.toLowerCase().includes(query.toLowerCase()))
  );
  return (
    <section className="space-y-3">
      <div className="flex flex-wrap gap-2">
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search findings…"
          aria-label="Search findings"
          className="min-w-48 flex-1 rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] px-3 py-2 text-sm outline-none focus:border-blue-500" />
        <select value={severity} onChange={(e) => setSeverity(e.target.value)} aria-label="Filter by severity"
          className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] px-3 py-2 text-sm capitalize">
          {["all", "critical", "high", "medium", "low", "info"].map((s) => <option key={s} value={s}>{s}</option>)}
        </select>
        <select value={confidence} onChange={(e) => setConfidence(e.target.value)} aria-label="Filter by confidence"
          className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] px-3 py-2 text-sm capitalize">
          {["all", "verified", "inferred", "possible", "unresolved"].map((s) => <option key={s} value={s}>{s}</option>)}
        </select>
      </div>
      {message && <p className="text-xs text-[var(--text-muted)]" aria-live="polite">{message}</p>}
      {findings.map((finding) => (
        <div key={finding.findingKey ?? finding.title} className="space-y-2">
          <FindingCard finding={{ ...finding, status: (finding.id && statuses[finding.id]) || finding.status }} />
          <div className="flex gap-2">
            {["accepted", "dismissed", "open"].map((status) => (
              <button key={status} onClick={() => updateStatus(finding, status)}
                className="rounded-full border border-[var(--border-default)] px-3 py-1 text-xs capitalize hover:bg-[var(--bg-hover)]">
                {status === "accepted" ? "Acknowledge" : status === "dismissed" ? "Dismiss" : "Reopen"}
              </button>
            ))}
          </div>
        </div>
      ))}
      {findings.length === 0 && <p className="text-sm text-[var(--text-muted)]">No findings match the current filters.</p>}
    </section>
  );
}

function HistoryTab({ history }: { history: Revision[] }) {
  if (!history.length) return <p className="rounded-xl border border-[var(--border-default)] p-4 text-sm text-[var(--text-secondary)]">No stored analysis history for this PR yet.</p>;
  const [latest, previous] = history;
  const latestKeys = new Set(latest.findings.map((f) => f.findingKey));
  const previousKeys = new Set((previous?.findings ?? []).map((f) => f.findingKey));
  const added = latest.findings.filter((f) => !previousKeys.has(f.findingKey));
  const removed = (previous?.findings ?? []).filter((f) => !latestKeys.has(f.findingKey));
  return (
    <section className="space-y-3">
      {history.map((revision) => (
        <article key={revision.id} className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4">
          <p className="text-sm font-medium">{new Date(revision.createdAt).toLocaleString()} · {revision.status}</p>
          <p className="mt-1 break-all font-mono text-xs text-[var(--text-muted)]">
            merge-base {(revision.mergeBaseSha ?? revision.baseSha).slice(0, 12)} → head {revision.headSha.slice(0, 12)}
          </p>
          <p className="mt-1 text-xs text-[var(--text-secondary)]">
            Risk {String(revision.summary.riskScore ?? "—")}/100 · changed files {String(revision.summary.changedFiles ?? "—")} ·
            impacted {String(revision.summary.impactedFiles ?? "—")} · findings {revision.findings.length}
          </p>
        </article>
      ))}
      {previous && (
        <div className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5">
          <h2 className="font-semibold">Latest vs previous analysis</h2>
          <p className="mt-2 text-sm text-[var(--text-secondary)]">
            New findings: {added.length} · no longer present: {removed.length}.
            Comparison uses exact revision identifiers; different head commits are not treated as equivalent.
          </p>
          {added.length > 0 && <ul className="mt-2 list-disc pl-5 text-xs">{added.map((f) => <li key={f.findingKey}>New: {f.title}</li>)}</ul>}
          {removed.length > 0 && <ul className="mt-2 list-disc pl-5 text-xs">{removed.map((f) => <li key={f.findingKey}>Gone: {f.title}</li>)}</ul>}
        </div>
      )}
    </section>
  );
}
