"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowLeft, BrainCircuit, ShieldCheck, Search, Plus, Loader2, RefreshCw } from "lucide-react";

type Finding = {
  id: string; category: string; severity: string; confidence: string; status: string;
  origin?: string; title: string; explanation: string; filePath?: string | null;
  startLine?: number | null; recommendation?: string | null; evidence: string[];
};
type Check = { id: string; label: string; status: string; detail: string };
type SnapshotMeta = { id: string; path: string; kind: string; status: string; reason?: string | null; byteCount: number; contentHash?: string | null };
type CiCheck = { id: string; name: string; status: string; conclusion?: string | null; htmlUrl?: string | null; durationMs?: number | null };
type Run = {
  id: string; readiness: string; score: number; coverage: number; summary: string;
  baseSha: string; mergeBaseSha?: string | null; headSha: string; createdAt?: string;
  aiStatus?: string; aiProvider?: string | null; aiModel?: string | null;
  checks: Check[]; findings: Finding[]; metrics?: Record<string, unknown>;
  snapshots?: SnapshotMeta[]; ciChecks?: CiCheck[];
  pullRequest?: { number: number; title: string } | null;
  changedFiles?: Array<{ path: string; status: string; additions: number; deletions: number; patch?: string | null }>;
};
type Memory = {
  id: string; category: string; title: string; description: string; reasoning?: string | null;
  status: string; confidence: string; stale: boolean; staleStatus?: string;
  filePaths: string[]; symbols: string[]; evidence: string[]; sourceRef?: string | null;
  relatedPr?: number | null; relevance?: number; retrievalExplanation?: string[];
  events?: Array<{ id: string; eventType: string; createdAt: string; reason?: string | null }>;
};

const VERIFY_TABS = ["Overview", "Checks", "Findings", "Source Diff", "Test Impact", "CI Execution", "Constraints", "History"] as const;
const CATEGORIES = ["decision", "convention", "rejected_approach", "historical_bug", "implementation_note", "api_contract", "database_constraint", "security_requirement", "performance_constraint", "deployment_rule", "testing_convention", "dependency_decision"];

function badge(status: string) {
  const color = ["passed", "accepted", "ready_for_review", "success", "retrieved"].includes(status)
    ? "text-green-500 border-green-500/40"
    : ["failed", "verification_failed", "rejected"].includes(status)
      ? "text-red-500 border-red-500/40"
      : ["needs_review", "insufficient_evidence", "changes_require_attention", "ready_with_warnings", "proposed", "under_review"].includes(status)
        ? "text-amber-500 border-amber-500/40"
        : "text-[var(--text-secondary)] border-[var(--border-default)]";
  return <span className={`inline-block rounded-full border px-2 py-0.5 text-xs font-medium ${color}`}>{status.replaceAll("_", " ")}</span>;
}

export function VerificationMemoryView({ projectId, initialTab = "verify", initialPr = "" }: {
  projectId: string; initialTab?: "verify" | "memory"; initialPr?: string;
}) {
  const [tab, setTab] = useState<"verify" | "memory">(initialTab);
  const [verifyTab, setVerifyTab] = useState<(typeof VERIFY_TABS)[number]>("Overview");
  const [pr, setPr] = useState(initialPr);
  const [run, setRun] = useState<Run | null>(null);
  const [runs, setRuns] = useState<Run[]>([]);
  const [memories, setMemories] = useState<Memory[]>([]);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("");
  const [findingFilter, setFindingFilter] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [form, setForm] = useState(false);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [reasoning, setReasoning] = useState("");
  const [category, setCategory] = useState("decision");
  const [contextTask, setContextTask] = useState("");
  const [contextResult, setContextResult] = useState<Array<Memory & { retrievalExplanation?: string[] }> | null>(null);
  const [selectedMemory, setSelectedMemory] = useState<Memory | null>(null);

  const load = useCallback(async () => {
    const params = new URLSearchParams();
    if (query) params.set("q", query);
    if (statusFilter) params.set("status", statusFilter);
    if (categoryFilter) params.set("category", categoryFilter);
    const [vr, mr] = await Promise.all([
      fetch(`/api/projects/${projectId}/verification`),
      fetch(`/api/projects/${projectId}/engineering-memory?${params.toString()}`),
    ]);
    if (vr.ok) { const d = await vr.json(); setRuns(d.runs ?? []); }
    if (mr.ok) { const d = await mr.json(); setMemories(d.memories ?? []); setCounts(d.counts ?? {}); }
  }, [projectId, query, statusFilter, categoryFilter]);

  useEffect(() => {
    const t = setTimeout(() => load().catch(() => setError("Unable to load project intelligence.")), 250);
    return () => clearTimeout(t);
  }, [load]);

  async function verify(e: React.FormEvent) {
    e.preventDefault(); setLoading(true); setError(""); setNotice("");
    try {
      const response = await fetch(`/api/projects/${projectId}/verification`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pullRequestNumber: Number(pr) }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error?.message ?? "Verification failed");
      setRun(data.run); setVerifyTab("Overview");
      await load();
    } catch (err) { setError(err instanceof Error ? err.message : "Verification failed"); }
    finally { setLoading(false); }
  }

  async function saveMemory(e: React.FormEvent) {
    e.preventDefault(); setLoading(true); setError("");
    try {
      const response = await fetch(`/api/projects/${projectId}/engineering-memory`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title, description, reasoning, category }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error?.message ?? "Could not save memory");
      setTitle(""); setDescription(""); setReasoning(""); setForm(false);
      setNotice("Saved as proposed. Accept it after review to include it in agent context.");
      await load();
    } catch (err) { setError(err instanceof Error ? err.message : "Could not save memory"); }
    finally { setLoading(false); }
  }

  async function memoryAction(id: string, action: string) {
    setError("");
    const response = await fetch(`/api/projects/${projectId}/engineering-memory/${id}`, {
      method: "PATCH", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action }),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) { setError(data.error?.message ?? "Memory action failed"); return; }
    await load();
    if (selectedMemory?.id === id) setSelectedMemory({ ...selectedMemory, ...data.memory });
  }

  async function openMemory(id: string) {
    const response = await fetch(`/api/projects/${projectId}/engineering-memory/${id}`);
    if (response.ok) { const d = await response.json(); setSelectedMemory(d.memory); }
  }

  async function archiveMemory(id: string) {
    const response = await fetch(`/api/projects/${projectId}/engineering-memory/${id}`, { method: "DELETE" });
    if (response.ok) { setSelectedMemory(null); await load(); }
  }

  async function extract() {
    setLoading(true); setError(""); setNotice("");
    try {
      const response = await fetch(`/api/projects/${projectId}/engineering-memory/extract`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ limit: 15 }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error?.message ?? "Extraction failed");
      setNotice(`Scanned ${data.scanned} merged PRs: ${data.created} new proposed candidate(s), ${data.skipped} already extracted. Nothing was auto-accepted.`);
      await load();
    } catch (err) { setError(err instanceof Error ? err.message : "Extraction failed"); }
    finally { setLoading(false); }
  }

  async function previewContext() {
    const response = await fetch(`/api/projects/${projectId}/engineering-memory/context`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ task: contextTask, limit: 12 }),
    });
    const data = await response.json().catch(() => ({}));
    if (response.ok) setContextResult(data.context ?? []);
    else setError(data.error?.message ?? "Context preview failed");
  }

  async function findingAction(id: string, status: string) {
    const response = await fetch(`/api/projects/${projectId}/verification/findings/${id}`, {
      method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ status }),
    });
    if (response.ok) {
      const update = (r: Run | null) => r ? { ...r, findings: r.findings.map((f) => f.id === id ? { ...f, status } : f) } : r;
      setRun(update(run)); setRuns(runs.map((r) => update(r) as Run));
    }
  }

  const active = run ?? runs[0] ?? null;
  const metrics = (active?.metrics ?? {}) as Record<string, number | string>;
  const filteredFindings = useMemo(
    () => (active?.findings ?? []).filter((f) => !findingFilter || f.severity === findingFilter || f.status === findingFilter),
    [active, findingFilter]
  );

  return (
    <main className="mx-auto max-w-6xl space-y-6 p-5 sm:p-8">
      <header className="flex flex-wrap items-center gap-3">
        <Link href={`/projects/${projectId}/pull-requests`} className="rounded-lg border border-[var(--border-default)] p-2" aria-label="Back to PR Impact">
          <ArrowLeft className="h-4 w-4" />
        </Link>
        <div className="min-w-0 flex-1">
          <p className="text-xs font-semibold uppercase tracking-wider text-blue-500">RepoLens Intelligence</p>
          <h1 className="text-2xl font-semibold">Verification &amp; Engineering Memory</h1>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            Exact-revision source evidence, honest readiness, and persistent repository knowledge.
          </p>
        </div>
      </header>

      <div className="flex gap-2 border-b border-[var(--border-default)]">
        <button onClick={() => setTab("verify")} className={`border-b-2 px-4 py-3 text-sm font-semibold ${tab === "verify" ? "border-blue-500 text-blue-500" : "border-transparent text-[var(--text-secondary)]"}`}>
          <ShieldCheck className="mr-2 inline h-4 w-4" />Change verification
        </button>
        <button onClick={() => setTab("memory")} className={`border-b-2 px-4 py-3 text-sm font-semibold ${tab === "memory" ? "border-blue-500 text-blue-500" : "border-transparent text-[var(--text-secondary)]"}`}>
          <BrainCircuit className="mr-2 inline h-4 w-4" />Engineering memory
        </button>
      </div>

      {error && <div role="alert" className="rounded-xl border border-red-500/30 bg-red-500/5 p-3 text-sm text-red-500">{error}</div>}
      {notice && <div className="rounded-xl border border-green-500/30 bg-green-500/5 p-3 text-sm">{notice}</div>}

      {tab === "verify" ? (
        <section className="space-y-5">
          <form onSubmit={verify} className="flex flex-col gap-3 rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 sm:flex-row sm:items-end">
            <label className="flex-1 text-sm font-medium">
              GitHub pull request number
              <input value={pr} onChange={(e) => setPr(e.target.value)} inputMode="numeric"
                placeholder="Run PR Impact first, then enter its number"
                className="mt-2 block w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] px-3 py-2.5" />
            </label>
            <button disabled={loading || !/^\d+$/.test(pr) || Number(pr) < 1}
              className="inline-flex items-center justify-center gap-2 rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-50">
              {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <ShieldCheck className="h-4 w-4" />}
              Verify change
            </button>
          </form>

          {!active && (
            <div className="rounded-2xl border border-dashed border-[var(--border-default)] p-8 text-center text-sm text-[var(--text-secondary)]">
              No verification run yet. Analyse a PR in PR Impact, then verify it here.
              Source is fetched at the exact merge-base and head commits — never from a branch name.
            </div>
          )}

          {active && (
            <>
              <div className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5">
                <div className="flex flex-wrap items-center gap-3">
                  <h2 className="text-lg font-semibold">
                    {active.pullRequest ? `PR #${active.pullRequest.number} — ${active.pullRequest.title}` : "Verification result"}
                  </h2>
                  {badge(active.readiness)}
                  <span className="text-sm text-[var(--text-secondary)]">Heuristic score {active.score}/100 (not a merge-safety probability)</span>
                </div>
                <p className="mt-2 text-sm text-[var(--text-secondary)]">{active.summary}</p>
                <p className="mt-2 font-mono text-xs text-[var(--text-secondary)]">
                  merge-base {(active.mergeBaseSha ?? active.baseSha).slice(0, 12)} → head {active.headSha.slice(0, 12)}
                  {" · "}AI: {active.aiStatus ?? "unavailable"}{active.aiProvider ? ` (${active.aiProvider}${active.aiModel ? `/${active.aiModel}` : ""})` : ""}
                </p>
                <div className="mt-4 grid grid-cols-2 gap-3 text-center sm:grid-cols-4 lg:grid-cols-8">
                  {[
                    ["Source coverage", `${metrics.sourceCoveragePercent ?? active.coverage}%`],
                    ["Snapshots", `${metrics.retrievedSnapshots ?? "–"}/${metrics.requiredSnapshots ?? "–"}`],
                    ["Findings", String(active.findings.length)],
                    ["Tests discovered", String(metrics.testsDiscovered ?? "–")],
                    ["CI checks", String(metrics.ciChecks ?? active.ciChecks?.length ?? 0)],
                    ["CI passed", String(metrics.ciPassed ?? "–")],
                    ["CI failed", String(metrics.ciFailed ?? "–")],
                    ["Memories used", String(metrics.memoriesEvaluated ?? "–")],
                  ].map(([label, value]) => (
                    <div key={label} className="rounded-xl border border-[var(--border-default)] p-3">
                      <div className="text-lg font-semibold">{value}</div>
                      <div className="text-xs text-[var(--text-secondary)]">{label}</div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="flex flex-wrap gap-2" role="tablist" aria-label="Verification views">
                {VERIFY_TABS.map((t) => (
                  <button key={t} role="tab" aria-selected={verifyTab === t} onClick={() => setVerifyTab(t)}
                    className={`rounded-full border px-3 py-1.5 text-sm ${verifyTab === t ? "border-blue-500 bg-blue-600 text-white" : "border-[var(--border-default)]"}`}>
                    {t}
                  </button>
                ))}
              </div>

              <div className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5">
                {verifyTab === "Overview" && (
                  <div className="space-y-3 text-sm">
                    <p>Readiness: {badge(active.readiness)}</p>
                    <p className="text-[var(--text-secondary)]">
                      Source coverage {String(metrics.sourceCoveragePercent ?? active.coverage)}% · symbol coverage {String(metrics.symbolCoveragePercent ?? "–")}%
                      · rule coverage {String(metrics.ruleCoveragePercent ?? "–")}% · unsupported files {String(metrics.unsupportedFiles ?? 0)}.
                      These are separate metrics and are never merged into one misleading percentage.
                    </p>
                    {Array.isArray(metrics.scoreFactors) && (metrics.scoreFactors as Array<{ factor: string; points: number }>).length > 0 && (
                      <div>
                        <p className="font-medium">Score factors</p>
                        <ul className="mt-1 list-disc pl-5 text-[var(--text-secondary)]">
                          {(metrics.scoreFactors as Array<{ factor: string; points: number }>).map((f) => (
                            <li key={f.factor}>{f.factor}: {f.points}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                    <p className="text-[var(--text-secondary)]">
                      Next: review findings, confirm CI execution evidence, and check applicable engineering constraints before merging.
                    </p>
                  </div>
                )}
                {verifyTab === "Checks" && (
                  <ul className="space-y-3">
                    {active.checks.map((c) => (
                      <li key={c.id} className="flex flex-wrap items-start gap-3 text-sm">
                        {badge(c.status)}
                        <div className="min-w-0 flex-1">
                          <p className="font-medium">{c.label}</p>
                          <p className="text-[var(--text-secondary)]">{c.detail}</p>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
                {verifyTab === "Findings" && (
                  <div className="space-y-4">
                    <label className="text-sm">Filter{" "}
                      <select value={findingFilter} onChange={(e) => setFindingFilter(e.target.value)}
                        className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] px-2 py-1.5">
                        <option value="">All</option>
                        {["critical", "high", "medium", "low", "info", "needs_review", "accepted", "dismissed", "fixed", "false_positive"].map((s) => (
                          <option key={s} value={s}>{s}</option>
                        ))}
                      </select>
                    </label>
                    {filteredFindings.length === 0 && <p className="text-sm text-[var(--text-secondary)]">No findings in this filter.</p>}
                    {filteredFindings.map((f) => (
                      <article key={f.id} className="rounded-xl border border-[var(--border-default)] p-4 text-sm">
                        <div className="flex flex-wrap items-center gap-2">
                          {badge(f.severity)}{badge(f.confidence + " confidence")}{badge(f.status)}
                          <span className="text-xs text-[var(--text-secondary)]">{f.origin ?? "deterministic"} · {f.category}</span>
                        </div>
                        <h3 className="mt-2 font-semibold">{f.title}</h3>
                        <p className="mt-1 text-[var(--text-secondary)]">{f.explanation}</p>
                        {f.filePath && <p className="mt-1 font-mono text-xs">{f.filePath}{f.startLine ? `:${f.startLine}` : ""}</p>}
                        <ul className="mt-2 list-disc pl-5 text-xs text-[var(--text-secondary)]">
                          {f.evidence.map((e, i) => <li key={i}>{e}</li>)}
                        </ul>
                        {f.recommendation && <p className="mt-2 text-xs">Fix: {f.recommendation}</p>}
                        <div className="mt-3 flex flex-wrap gap-2">
                          {["accepted", "dismissed", "fixed", "false_positive", "needs_review"].map((s) => (
                            <button key={s} onClick={() => findingAction(f.id, s)}
                              className="rounded-full border border-[var(--border-default)] px-3 py-1 text-xs">
                              Mark {s.replaceAll("_", " ")}
                            </button>
                          ))}
                        </div>
                      </article>
                    ))}
                  </div>
                )}
                {verifyTab === "Source Diff" && (
                  <div className="space-y-4 text-sm">
                    <p className="text-[var(--text-secondary)]">
                      Snapshot metadata only — source content is fetched for verification and never stored or shown from the database.
                    </p>
                    {(active.snapshots ?? []).map((s) => (
                      <div key={s.id} className="flex flex-wrap items-center gap-2">
                        {badge(s.status)}<span className="font-mono text-xs">{s.kind} · {s.path}</span>
                        <span className="text-xs text-[var(--text-secondary)]">
                          {s.byteCount} bytes{s.contentHash ? ` · sha256 ${s.contentHash.slice(0, 12)}` : ""}{s.reason ? ` · ${s.reason}` : ""}
                        </span>
                      </div>
                    ))}
                    {(active.changedFiles ?? []).map((f) => (
                      <details key={f.path} className="rounded-xl border border-[var(--border-default)] p-3">
                        <summary className="cursor-pointer font-mono text-xs">{f.path} ({f.status}, +{f.additions}/−{f.deletions})</summary>
                        {f.patch
                          ? <pre className="mt-2 max-h-80 overflow-auto whitespace-pre-wrap text-xs">{f.patch.slice(0, 12000)}</pre>
                          : <p className="mt-2 text-xs text-[var(--text-secondary)]">GitHub did not include a patch for this file (binary or very large).</p>}
                      </details>
                    ))}
                    {!active.changedFiles?.length && <p className="text-[var(--text-secondary)]">Run a fresh verification to see changed-file patches here.</p>}
                  </div>
                )}
                {verifyTab === "Test Impact" && (
                  <div className="space-y-2 text-sm">
                    <p>Tests discovered through the graph: <strong>{String(metrics.testsDiscovered ?? "–")}</strong></p>
                    <p>CI checks executed at this head SHA: <strong>{String(metrics.testsExecuted ?? 0)}</strong>
                      {" "}(passed {String(metrics.testsPassed ?? 0)}, failed {String(metrics.testsFailed ?? 0)})</p>
                    <p className="text-[var(--text-secondary)]">
                      A discovered test is never shown as executed. RepoLens does not run untrusted repository scripts;
                      execution evidence comes from GitHub CI only.
                    </p>
                  </div>
                )}
                {verifyTab === "CI Execution" && (
                  <div className="space-y-3 text-sm">
                    {(active.ciChecks ?? []).length === 0 && (
                      <p className="text-[var(--text-secondary)]">
                        No GitHub check runs were found for head {active.headSha.slice(0, 12)}.
                        CI evidence is unavailable — tests are not claimed as passed.
                      </p>
                    )}
                    {(active.ciChecks ?? []).map((c) => (
                      <div key={c.id} className="flex flex-wrap items-center gap-2">
                        {badge(c.conclusion ?? c.status)}
                        <span className="font-medium">{c.name}</span>
                        {c.durationMs != null && <span className="text-xs text-[var(--text-secondary)]">{Math.round(c.durationMs / 1000)}s</span>}
                        {c.htmlUrl && <a className="text-xs text-blue-500 underline" href={c.htmlUrl} target="_blank" rel="noreferrer">View run</a>}
                      </div>
                    ))}
                  </div>
                )}
                {verifyTab === "Constraints" && (
                  <div className="space-y-2 text-sm">
                    <p>Accepted memories evaluated: <strong>{String(metrics.memoriesEvaluated ?? "–")}</strong></p>
                    <p className="text-[var(--text-secondary)]">
                      Applicable constraints appear as findings with low confidence — review reminders, not asserted violations.
                    </p>
                    <button onClick={() => setTab("memory")} className="text-blue-500 underline">Open Engineering Memory</button>
                  </div>
                )}
                {verifyTab === "History" && (
                  <ul className="space-y-3 text-sm">
                    {runs.map((r) => (
                      <li key={r.id} className="flex flex-wrap items-center gap-2">
                        {badge(r.readiness)}
                        <span>{r.pullRequest ? `PR #${r.pullRequest.number}` : "PR"} · head {r.headSha.slice(0, 12)} · score {r.score} · {r.findings.length} findings</span>
                        <span className="text-xs text-[var(--text-secondary)]">{r.createdAt ? new Date(r.createdAt).toLocaleString() : ""}</span>
                        <button className="text-xs text-blue-500 underline" onClick={() => { setRun(r); setVerifyTab("Overview"); }}>Open</button>
                      </li>
                    ))}
                    {runs.length === 0 && <li className="text-[var(--text-secondary)]">No previous runs. Re-verifying never overwrites history.</li>}
                  </ul>
                )}
              </div>
            </>
          )}
        </section>
      ) : (
        <section className="space-y-5">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            {["accepted", "proposed", "under_review", "rejected", "superseded", "deprecated"].map((s) => (
              <span key={s} className="rounded-full border border-[var(--border-default)] px-3 py-1">
                {s.replaceAll("_", " ")}: {counts[s] ?? 0}
              </span>
            ))}
            <span className="flex-1" />
            <button onClick={extract} disabled={loading}
              className="inline-flex items-center gap-2 rounded-lg border border-[var(--border-default)] px-4 py-2 font-medium disabled:opacity-50">
              <RefreshCw className="h-4 w-4" />Extract from merged PRs
            </button>
            <button onClick={() => setForm(!form)}
              className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 font-semibold text-white">
              <Plus className="h-4 w-4" />New memory
            </button>
          </div>

          {form && (
            <form onSubmit={saveMemory} className="space-y-3 rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5">
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="text-sm font-medium">Title
                  <input value={title} onChange={(e) => setTitle(e.target.value)} required
                    className="mt-1 block w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] px-3 py-2" />
                </label>
                <label className="text-sm font-medium">Category
                  <select value={category} onChange={(e) => setCategory(e.target.value)}
                    className="mt-1 block w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] px-3 py-2">
                    {CATEGORIES.map((c) => <option key={c} value={c}>{c.replaceAll("_", " ")}</option>)}
                  </select>
                </label>
              </div>
              <label className="block text-sm font-medium">Description
                <textarea value={description} onChange={(e) => setDescription(e.target.value)} required rows={3}
                  className="mt-1 block w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] px-3 py-2" />
              </label>
              <label className="block text-sm font-medium">Reasoning
                <textarea value={reasoning} onChange={(e) => setReasoning(e.target.value)} rows={2}
                  className="mt-1 block w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] px-3 py-2" />
              </label>
              <p className="text-xs text-[var(--text-secondary)]">New memories start as proposed and need review before acceptance.</p>
              <button disabled={loading} className="rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-50">
                Save proposed memory
              </button>
            </form>
          )}

          <div className="flex flex-wrap gap-2">
            <label className="relative flex-1 min-w-52">
              <Search className="absolute left-3 top-2.5 h-4 w-4 text-[var(--text-secondary)]" />
              <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search memories (exact file/symbol + keyword, explainable)"
                className="w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] py-2 pl-9 pr-3 text-sm" />
            </label>
            <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} aria-label="Status filter"
              className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-2 py-2 text-sm">
              <option value="">All statuses</option>
              {["proposed", "under_review", "accepted", "rejected", "superseded", "deprecated"].map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
            <select value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)} aria-label="Category filter"
              className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-2 py-2 text-sm">
              <option value="">All categories</option>
              {CATEGORIES.map((c) => <option key={c} value={c}>{c.replaceAll("_", " ")}</option>)}
            </select>
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <ul className="space-y-3">
              {memories.length === 0 && (
                <li className="rounded-2xl border border-dashed border-[var(--border-default)] p-6 text-sm text-[var(--text-secondary)]">
                  No memories match. Create one, or extract candidates from merged PR history.
                </li>
              )}
              {memories.map((m) => (
                <li key={m.id} className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4 text-sm">
                  <div className="flex flex-wrap items-center gap-2">
                    {badge(m.status)}<span className="text-xs text-[var(--text-secondary)]">{m.category.replaceAll("_", " ")} · {m.confidence}</span>
                    {(m.stale || m.staleStatus === "possibly_stale") && badge("possibly stale")}
                  </div>
                  <button onClick={() => openMemory(m.id)} className="mt-2 text-left font-semibold hover:underline">{m.title}</button>
                  <p className="mt-1 line-clamp-3 text-[var(--text-secondary)]">{m.description}</p>
                  {m.retrievalExplanation && m.retrievalExplanation.length > 0 && (
                    <p className="mt-1 text-xs text-[var(--text-secondary)]">Why matched: {m.retrievalExplanation.join("; ")}</p>
                  )}
                  <div className="mt-3 flex flex-wrap gap-2">
                    {(m.status === "proposed" || m.status === "under_review") && (
                      <>
                        <button onClick={() => memoryAction(m.id, "accept")} className="rounded-full bg-green-600 px-3 py-1 text-xs font-semibold text-white">Accept</button>
                        <button onClick={() => memoryAction(m.id, "reject")} className="rounded-full border border-[var(--border-default)] px-3 py-1 text-xs">Reject</button>
                        {m.status === "proposed" && (
                          <button onClick={() => memoryAction(m.id, "submit_review")} className="rounded-full border border-[var(--border-default)] px-3 py-1 text-xs">Submit for review</button>
                        )}
                      </>
                    )}
                    {m.status === "rejected" && (
                      <button onClick={() => memoryAction(m.id, "repropose")} className="rounded-full border border-[var(--border-default)] px-3 py-1 text-xs">Re-propose</button>
                    )}
                    {m.status === "accepted" && (
                      <>
                        <button onClick={() => memoryAction(m.id, "mark_stale")} className="rounded-full border border-[var(--border-default)] px-3 py-1 text-xs">Mark possibly stale</button>
                        <button onClick={() => memoryAction(m.id, "revalidate")} className="rounded-full border border-[var(--border-default)] px-3 py-1 text-xs">Revalidate</button>
                        <button onClick={() => memoryAction(m.id, "deprecate")} className="rounded-full border border-[var(--border-default)] px-3 py-1 text-xs">Deprecate</button>
                      </>
                    )}
                    <button onClick={() => archiveMemory(m.id)} className="rounded-full border border-[var(--border-default)] px-3 py-1 text-xs">Archive</button>
                  </div>
                </li>
              ))}
            </ul>

            <div className="space-y-4">
              {selectedMemory && (
                <article className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 text-sm">
                  <div className="flex flex-wrap gap-2">{badge(selectedMemory.status)}<span className="text-xs">{selectedMemory.category}</span></div>
                  <h3 className="mt-2 font-semibold">{selectedMemory.title}</h3>
                  <p className="mt-2">{selectedMemory.description}</p>
                  {selectedMemory.reasoning && <p className="mt-2 text-[var(--text-secondary)]">Reasoning: {selectedMemory.reasoning}</p>}
                  {selectedMemory.filePaths.length > 0 && <p className="mt-2 font-mono text-xs">Files: {selectedMemory.filePaths.join(", ")}</p>}
                  {selectedMemory.symbols.length > 0 && <p className="mt-1 font-mono text-xs">Symbols: {selectedMemory.symbols.join(", ")}</p>}
                  {selectedMemory.sourceRef && (
                    <p className="mt-2 text-xs">Source: <a className="text-blue-500 underline" href={selectedMemory.sourceRef} target="_blank" rel="noreferrer">{selectedMemory.sourceRef}</a></p>
                  )}
                  {selectedMemory.events && selectedMemory.events.length > 0 && (
                    <div className="mt-3">
                      <p className="font-medium">Audit history</p>
                      <ul className="mt-1 space-y-1 text-xs text-[var(--text-secondary)]">
                        {selectedMemory.events.map((e) => (
                          <li key={e.id}>{new Date(e.createdAt).toLocaleString()} — {e.eventType}{e.reason ? `: ${e.reason}` : ""}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                </article>
              )}

              <div className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 text-sm">
                <h3 className="font-semibold">Agent context preview</h3>
                <p className="mt-1 text-[var(--text-secondary)]">
                  See exactly which accepted, current memories a coding agent would receive.
                  Retrieval is explainable hybrid (exact file/symbol + keyword), not semantic/vector search.
                </p>
                <div className="mt-3 flex gap-2">
                  <input value={contextTask} onChange={(e) => setContextTask(e.target.value)}
                    placeholder="Task, e.g. change database access in src/db.ts"
                    className="flex-1 rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] px-3 py-2" />
                  <button onClick={previewContext} className="rounded-lg bg-blue-600 px-4 py-2 font-semibold text-white">Preview</button>
                </div>
                {contextResult && (
                  <ul className="mt-3 space-y-2">
                    {contextResult.length === 0 && <li className="text-[var(--text-secondary)]">No accepted memories match this task.</li>}
                    {contextResult.map((m) => (
                      <li key={m.id} className="rounded-xl border border-[var(--border-default)] p-3">
                        <p className="font-medium">{m.title}</p>
                        <p className="text-xs text-[var(--text-secondary)]">
                          relevance {m.relevance} · {(m.retrievalExplanation ?? []).join("; ")}
                        </p>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          </div>
        </section>
      )}
    </main>
  );
}
