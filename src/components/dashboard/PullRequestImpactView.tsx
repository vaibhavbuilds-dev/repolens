"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowLeft, GitPullRequest, Loader2, ShieldCheck, AlertTriangle } from "lucide-react";

type Result = {
  pullRequest: { number: number; title: string; state: string; base: { ref: string; sha: string }; head: { ref: string; sha: string } };
  revision: { id: string; baseSha: string; headSha: string };
  analysis: {
    summary: { changedFiles: number; changedSymbols: number; impactedFiles: number; impactedTests: number; riskScore: number; findingsBySeverity: Record<string, number> };
    fileChanges: Array<{ path: string; status: string; additions: number; deletions: number; symbolChanges: Array<{ name: string; kind: string; symbolKind: string; evidence: string }> }>;
    paths: Array<{ changedPath: string; impactedPath: string; depth: number; confidence: string; evidence: string[] }>;
    tests: Array<{ path: string; changedPath: string; confidence: string }>;
    findings: Array<{ title: string; severity: string; riskScore: number; confidence: string; summary: string; filePath: string; symbolName?: string; evidence: string[] }>;
    limitations: string[];
  };
};

export function PullRequestImpactView({ projectId }: { projectId: string }) {
  const [number, setNumber] = useState("");
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function analyze(event: React.FormEvent) {
    event.preventDefault();
    if (loading || !/^\d+$/.test(number) || Number(number) <= 0) return;
    setLoading(true);
    setError("");
    setResult(null);
    try {
      const response = await fetch(`/api/projects/${projectId}/pull-requests/${number}/analyze`, { method: "POST" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error?.message ?? "Pull request analysis failed.");
      setResult(data as Result);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to analyze this pull request.");
    } finally {
      setLoading(false);
    }
  }

  const summary = result?.analysis.summary;
  return (
    <div className="mx-auto max-w-6xl space-y-6 p-5 sm:p-8">
      <div className="flex items-center gap-3">
        <Link href={`/projects/${projectId}`} className="rounded-lg border border-[var(--border-default)] p-2 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]" aria-label="Back to project"><ArrowLeft className="h-4 w-4" /></Link>
        <div className="min-w-0 flex-1"><p className="text-xs font-semibold uppercase tracking-wider text-blue-500">RepoLens Intelligence</p><h1 className="text-2xl font-semibold">PR Impact Intelligence</h1><p className="mt-1 text-sm text-[var(--text-secondary)]">Understand changed symbols, downstream impact, affected tests, and evidence-backed risk.</p></div><div className="flex flex-wrap gap-2"><Link href={`/projects/${projectId}/verification`} className="rounded-lg border border-[var(--border-default)] px-3 py-2 text-xs font-semibold hover:bg-[var(--bg-hover)]">Verify change</Link><Link href={`/projects/${projectId}/engineering-memory`} className="rounded-lg border border-[var(--border-default)] px-3 py-2 text-xs font-semibold hover:bg-[var(--bg-hover)]">Engineering memory</Link></div>
      </div>

      <form onSubmit={analyze} className="flex flex-col gap-3 rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 sm:flex-row sm:items-end">
        <label className="flex-1 text-sm font-medium">GitHub pull request number<input value={number} onChange={(event) => setNumber(event.target.value)} inputMode="numeric" placeholder="e.g. 42" className="mt-2 block w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] px-3 py-2.5 text-sm outline-none focus:border-blue-500" /></label>
        <button disabled={loading || !/^\d+$/.test(number) || Number(number) <= 0} className="inline-flex items-center justify-center gap-2 rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-blue-500 disabled:opacity-50">{loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <GitPullRequest className="h-4 w-4" />}{loading ? "Analyzing revisions…" : "Analyze pull request"}</button>
      </form>
      {error && <div role="alert" className="rounded-xl border border-red-500/30 bg-red-500/5 p-4 text-sm text-red-600">{error}</div>}

      {result && summary && <>
        <div className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5">
          <div className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="text-lg font-semibold">#{result.pullRequest.number} · {result.pullRequest.title}</h2><p className="mt-1 text-xs text-[var(--text-muted)]">{result.pullRequest.base.ref} ← {result.pullRequest.head.ref}</p></div><span className="rounded-full bg-emerald-500/10 px-3 py-1 text-xs font-medium text-emerald-600"><ShieldCheck className="mr-1 inline h-3.5 w-3.5" />Revision pinned</span></div>
          <div className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-5">{[["Changed files",summary.changedFiles],["Changed symbols",summary.changedSymbols],["Impacted files",summary.impactedFiles],["Affected tests",summary.impactedTests],["Risk score",`${summary.riskScore}/100`]].map(([label,value])=><div key={label} className="rounded-xl bg-[var(--bg-subtle)] p-3"><p className="text-xs text-[var(--text-muted)]">{label}</p><p className="mt-1 text-2xl font-semibold tabular-nums">{value}</p></div>)}</div>
          <div className="mt-4 flex flex-wrap gap-2">{Object.entries(summary.findingsBySeverity).map(([level,count])=><span key={level} className="rounded-full border border-[var(--border-default)] px-3 py-1 text-xs capitalize">{level}: {count}</span>)}</div>
        </div>

        <section className="space-y-3"><h2 className="text-lg font-semibold">Findings</h2>{result.analysis.findings.length ? result.analysis.findings.map((finding)=><article key={finding.filePath+finding.title} className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4"><div className="flex flex-wrap items-center gap-2"><span className="rounded bg-amber-500/10 px-2 py-1 text-xs font-semibold uppercase text-amber-600">{finding.severity}</span><span className="text-xs text-[var(--text-muted)]">Risk {finding.riskScore}/100 · {finding.confidence}</span></div><h3 className="mt-2 font-semibold">{finding.title}</h3><p className="mt-1 text-sm text-[var(--text-secondary)]">{finding.summary}</p><p className="mt-2 font-mono text-xs text-blue-500">{finding.filePath}{finding.symbolName ? ` · ${finding.symbolName}` : ""}</p><ul className="mt-2 list-disc pl-5 text-xs text-[var(--text-muted)]">{finding.evidence.map((item)=><li key={item}>{item}</li>)}</ul></article>) : <p className="rounded-xl border border-[var(--border-default)] p-4 text-sm text-[var(--text-secondary)]">No symbol-level findings were produced from the available snapshots.</p>}</section>

        <section className="space-y-3"><h2 className="text-lg font-semibold">Changed files and symbols</h2>{result.analysis.fileChanges.map((file)=><article key={file.path} className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4"><div className="flex flex-wrap justify-between gap-2"><span className="font-mono text-sm">{file.path}</span><span className="text-xs text-[var(--text-muted)]">{file.status} · +{file.additions} / -{file.deletions}</span></div>{file.symbolChanges.length > 0 && <ul className="mt-3 space-y-2">{file.symbolChanges.map((symbol)=><li key={symbol.name+symbol.kind} className="text-sm"><span className="mr-2 rounded bg-[var(--bg-subtle)] px-2 py-0.5 text-xs">{symbol.kind}</span><span className="font-medium">{symbol.symbolKind} {symbol.name}</span><p className="mt-1 text-xs text-[var(--text-muted)]">{symbol.evidence}</p></li>)}</ul>}</article>)}</section>

        <section className="grid gap-5 md:grid-cols-2"><div><h2 className="mb-3 text-lg font-semibold">Downstream impact paths</h2><div className="space-y-2">{result.analysis.paths.map((path,index)=><div key={path.changedPath+path.impactedPath} className="rounded-lg border border-[var(--border-default)] p-3 text-xs"><p className="font-mono">{path.changedPath} → {path.impactedPath}</p><p className="mt-1 text-[var(--text-muted)]">Depth {path.depth} · {path.confidence}</p></div>)}</div></div><div><h2 className="mb-3 text-lg font-semibold">Affected tests</h2><div className="space-y-2">{result.analysis.tests.map((test)=><div key={test.path+test.changedPath} className="rounded-lg border border-[var(--border-default)] p-3"><p className="font-mono text-xs">{test.path}</p><p className="mt-1 text-xs text-[var(--text-muted)]">Affected by {test.changedPath} · {test.confidence}</p></div>)}</div></div></section>

        {result.analysis.limitations.length > 0 && <section className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-4"><h2 className="font-semibold text-amber-600"><AlertTriangle className="mr-2 inline h-4 w-4" />Analysis limitations</h2><ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-[var(--text-secondary)]">{result.analysis.limitations.map((item)=><li key={item}>{item}</li>)}</ul></section>}
        <p className="break-all text-xs text-[var(--text-muted)]">Base: {result.revision.baseSha} · Head: {result.revision.headSha}</p>
      </>}
    </div>
  );
}
