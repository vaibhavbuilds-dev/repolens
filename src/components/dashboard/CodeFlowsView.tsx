"use client";

import { useEffect, useState } from "react";
import { ArrowDown, ArrowUpRight, CheckCircle2, HelpCircle, Loader2, Route } from "lucide-react";
import { MermaidDiagram } from "../MermaidDiagram";
import type { FlowStep } from "@/lib/types";

interface FlowItem {
  id: string;
  slug: string;
  category: string;
  title: string;
  description: string;
  entryFile: string;
  confidence: string;
  steps: FlowStep[];
  mermaidDiagram: string;
}

const focusRing =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg-canvas)]";

export function CodeFlowsView({
  projectId,
  onOpenFile,
}: {
  projectId: string;
  onOpenFile: (path: string, line?: number) => void;
}) {
  const [flows, setFlows] = useState<FlowItem[]>([]);
  const [selectedSlug, setSelectedSlug] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    fetch(`/api/projects/${projectId}/flows`)
      .then((r) => r.json())
      .then((data: { flows?: FlowItem[] }) => {
        const list = data.flows ?? [];
        setFlows(list);
        if (list.length > 0) setSelectedSlug(list[0].slug);
      })
      .finally(() => setLoading(false));
  }, [projectId]);

  if (loading) {
    return (
      <div className="flex h-full items-center justify-center gap-2.5 px-6 text-sm text-[var(--text-muted)]">
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
        Loading detected code flows…
      </div>
    );
  }

  if (flows.length === 0) {
    return (
      <div className="mx-auto w-full max-w-2xl px-4 py-10 sm:px-6 sm:py-14">
        <div className="rl-panel text-center">
          <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[var(--bg-subtle)]">
            <Route className="h-5 w-5 text-[var(--text-muted)]" aria-hidden="true" />
          </span>
          <p className="rl-eyebrow mt-5 text-[11px] font-semibold uppercase tracking-[0.18em] text-[var(--text-muted)]">
            Code flows
          </p>
          <h2 className="mt-2 text-xl font-semibold tracking-tight text-[var(--text-primary)]">
            No end-to-end flows detected
          </h2>
          <p className="mx-auto mt-2.5 max-w-md text-xs leading-relaxed text-[var(--text-secondary)]">
            RepoLens only displays flows backed by actual static imports, API route links, or database references found in the repository. Try inspecting the Architecture graph or File Explorer directly.
          </p>
        </div>
      </div>
    );
  }

  const activeFlow = flows.find((f) => f.slug === selectedSlug) ?? flows[0];
  const activeVerified = activeFlow.confidence === "verified";

  return (
    <div className="rl-view grid grid-cols-1 gap-8 lg:grid-cols-[320px_minmax(0,1fr)] lg:gap-10">
      {/* Flow selector */}
      <aside className="min-w-0">
        <div className="px-1">
          <p className="rl-eyebrow text-[11px] font-semibold uppercase tracking-[0.18em] text-[var(--text-muted)]">
            Traced paths
          </p>
          <h1 className="rl-display mt-2 text-4xl font-semibold tracking-tight text-[var(--text-primary)]">
            Code Flows
          </h1>
          <p className="mt-2.5 text-xs leading-relaxed text-[var(--text-muted)]">
            {flows.length} flow(s) traced from static call, import &amp; API evidence.
          </p>
          <p className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11px] text-[var(--text-muted)]">
            <span className="flex items-center gap-1.5">
              <span className="inline-block h-0.5 w-4 rounded-full bg-emerald-500" aria-hidden="true" />
              Solid · Verified
            </span>
            <span className="flex items-center gap-1.5">
              <span className="inline-block w-4 border-t-2 border-dashed border-amber-500" aria-hidden="true" />
              Dashed · Inferred
            </span>
          </p>
        </div>

        <div className="mt-6 space-y-3">
          {flows.map((flow) => {
            const active = flow.slug === activeFlow.slug;
            const verified = flow.confidence === "verified";
            return (
              <button
                key={flow.id}
                type="button"
                aria-pressed={active}
                onClick={() => setSelectedSlug(flow.slug)}
                className={`rl-panel w-full text-left transition ${
                  active
                    ? "ring-2 ring-[var(--accent)]"
                    : ""
                } ${focusRing}`}
              >
                <div className="flex items-start justify-between gap-3">
                  <span className="min-w-0 text-sm font-semibold leading-snug text-[var(--text-primary)]">
                    {flow.title}
                  </span>
                  <span
                    className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-[10px] font-medium ${
                      verified
                        ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                        : "bg-amber-500/15 text-amber-600 dark:text-amber-400"
                    }`}
                  >
                    {verified ? (
                      <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                    ) : (
                      <HelpCircle className="h-3 w-3" aria-hidden="true" />
                    )}
                    {flow.confidence}
                  </span>
                </div>
                <p className="mt-2 text-[11px] text-[var(--text-muted)]">
                  {flow.steps.length} step(s) · {flow.category.replace("_", " ")}
                </p>
              </button>
            );
          })}
        </div>
      </aside>

      {/* Active flow details */}
      <div className="min-w-0 space-y-6">
        <section className="rl-panel">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="rl-eyebrow text-[11px] font-semibold uppercase tracking-[0.18em] text-[var(--text-muted)]">
                {activeFlow.category.replace("_", " ")}
              </p>
              <h2 className="rl-section-title mt-2">
                {activeFlow.title}
              </h2>
            </div>
            <span
              className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-[10px] font-semibold uppercase tracking-wide ${
                activeVerified
                  ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                  : "bg-amber-500/15 text-amber-600 dark:text-amber-400"
              }`}
            >
              {activeVerified ? (
                <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
              ) : (
                <HelpCircle className="h-3 w-3" aria-hidden="true" />
              )}
              {activeVerified ? "Verified Static Path" : "Contains Inferred Links"}
            </span>
          </div>
          <p className="mt-3 max-w-2xl text-sm leading-relaxed text-[var(--text-secondary)]">
            {activeFlow.description}
          </p>

          {/* Step path — solid connector into a verified step,
              amber dashed connector into an inferred step */}
          <div className="mt-8">
            {activeFlow.steps.map((step, idx) => {
              const inferred = step.confidence === "inferred";
              const isLast = idx === activeFlow.steps.length - 1;
              const nextInferred =
                !isLast && activeFlow.steps[idx + 1].confidence === "inferred";
              return (
                <div key={`${step.filePath}-${idx}`} className="flex gap-3 sm:gap-4">
                  {/* Rail */}
                  <div className="flex w-8 shrink-0 flex-col items-center" aria-hidden="true">
                    <span
                      className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full font-mono text-xs font-semibold ${
                        inferred
                          ? "border border-dashed border-amber-500/70 bg-amber-500/15 text-amber-600 dark:text-amber-400"
                          : "bg-[var(--text-primary)] text-[var(--bg-canvas)]"
                      }`}
                    >
                      {step.order}
                    </span>
                    {!isLast && (
                      <>
                        <span
                          className={`mt-1.5 w-0 flex-1 ${
                            nextInferred
                              ? "border-l-2 border-dashed border-amber-500/70"
                              : "border-l-2 border-emerald-500/50"
                          }`}
                        />
                        <ArrowDown
                          className={`my-1 h-3.5 w-3.5 shrink-0 ${
                            nextInferred ? "text-amber-500" : "text-[var(--text-muted)]"
                          }`}
                        />
                      </>
                    )}
                  </div>

                  {/* Step card */}
                  <button
                    type="button"
                    onClick={() => onOpenFile(step.filePath, step.line)}
                    className={`group mb-3 flex min-w-0 flex-1 items-start justify-between gap-3 rounded-3xl p-4 text-left transition sm:p-5 ${
                      inferred
                        ? "bg-amber-500/[0.07] hover:bg-amber-500/10"
                        : "bg-[var(--bg-subtle)] hover:bg-[var(--bg-hover)]"
                    } ${focusRing}`}
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="break-words font-mono text-xs font-semibold text-[var(--text-primary)]">
                          {step.label}
                        </span>
                        <span className="rounded-full bg-[var(--bg-surface)] px-2.5 py-0.5 text-[10px] font-medium text-[var(--text-muted)]">
                          {step.role}
                        </span>
                        {inferred && (
                          <span className="rounded-full bg-amber-500/15 px-2.5 py-0.5 text-[10px] font-medium text-amber-600 dark:text-amber-400">
                            uncertain / inferred
                          </span>
                        )}
                      </div>
                      <p className="mt-1.5 truncate font-mono text-[11px] text-[var(--accent)]">
                        {step.filePath}
                        {step.line ? `:${step.line}` : ""}
                      </p>
                      <p className="mt-1.5 text-xs leading-relaxed text-[var(--text-secondary)]">
                        {step.detail}
                      </p>
                    </div>
                    <ArrowUpRight
                      className="h-4 w-4 shrink-0 text-[var(--text-muted)] transition group-hover:text-[var(--accent)]"
                      aria-hidden="true"
                    />
                  </button>
                </div>
              );
            })}
          </div>
        </section>

        {/* Mermaid diagram */}
        {activeFlow.mermaidDiagram && (
          <section className="rl-panel">
            <p className="rl-eyebrow text-[11px] font-semibold uppercase tracking-[0.18em] text-[var(--text-muted)]">
              Diagram
            </p>
            <h3 className="mt-2 text-lg font-semibold tracking-tight text-[var(--text-primary)]">
              Flow Diagram
            </h3>
            <div className="mt-5 overflow-x-auto">
              <MermaidDiagram chart={activeFlow.mermaidDiagram} />
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
