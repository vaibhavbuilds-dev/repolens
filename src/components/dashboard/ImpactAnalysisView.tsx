"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Background,
  Controls,
  MarkerType,
  ReactFlow,
  type Edge,
  type Node,
} from "@xyflow/react";
import {
  Check,
  CheckSquare,
  Copy,
  FileCode2,
  GitCompareArrows,
  Loader2,
  Square,
} from "lucide-react";
import type { ImpactResult } from "@/lib/impact";
import type { FileListItem } from "./types";
import { useTheme } from "../ThemeProvider";

const focusRing =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--accent)]";

const RELATION_COLOR: Record<string, string> = {
  target: "#4f6df5",
  direct_dependent: "#d97706",
  indirect_dependent: "#8a8f9e",
  test: "#059669",
  direct_import: "#64748b",
};

export function ImpactAnalysisView({
  projectId,
  initialPath,
  onOpenFile,
}: {
  projectId: string;
  initialPath?: string;
  onOpenFile: (path: string, line?: number) => void;
}) {
  const { theme } = useTheme();
  const [files, setFiles] = useState<FileListItem[]>([]);
  const [selectedPath, setSelectedPath] = useState<string>(initialPath ?? "");
  const [impact, setImpact] = useState<ImpactResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [showChecklist, setShowChecklist] = useState(false);
  const [checkedItems, setCheckedItems] = useState<Set<string>>(new Set());
  const [copiedChecklist, setCopiedChecklist] = useState(false);

  useEffect(() => {
    fetch(`/api/projects/${projectId}/files`)
      .then((r) => r.json())
      .then((data: { files?: FileListItem[] }) => {
        const list = (data.files ?? []).filter((f) => f.category !== "docs");
        setFiles(list);
        if (!initialPath && list.length > 0) {
          const preferred =
            list.find((f) => f.category === "model") ??
            list.find((f) => f.category === "service") ??
            list.find((f) => f.isImportant) ??
            list[0];
          setSelectedPath(preferred.path);
        }
      });
  }, [projectId, initialPath]);

  useEffect(() => {
    if (!selectedPath) return;
    setLoading(true);
    setCheckedItems(new Set());
    fetch(`/api/projects/${projectId}/impact?path=${encodeURIComponent(selectedPath)}`)
      .then((r) => r.json())
      .then((data: { impact?: ImpactResult }) => {
        setImpact(data.impact ?? null);
      })
      .finally(() => setLoading(false));
  }, [projectId, selectedPath]);

  const { rfNodes, rfEdges } = useMemo(() => {
    if (!impact) return { rfNodes: [] as Node[], rfEdges: [] as Edge[] };

    const cols = new Map<string, typeof impact.graph.nodes>();
    for (const n of impact.graph.nodes) {
      const colKey =
        n.relation === "indirect_dependent"
          ? "0"
          : n.relation === "direct_dependent" || n.relation === "test"
            ? "1"
            : n.relation === "target"
              ? "2"
              : "3";
      const list = cols.get(colKey) ?? [];
      list.push(n);
      cols.set(colKey, list);
    }

    const nodes: Node[] = [];
    ["0", "1", "2", "3"].forEach((key, colIdx) => {
      const items = cols.get(key) ?? [];
      items.forEach((n, rowIdx) => {
        nodes.push({
          id: n.id,
          position: { x: colIdx * 230 + 24, y: rowIdx * 76 + 30 },
          data: { label: `${n.label}` },
          style: {
            background: "var(--bg-surface)",
            color: "var(--text-primary)",
            border: `1.5px solid ${RELATION_COLOR[n.relation] ?? "#64748b"}`,
            borderRadius: 16,
            boxShadow: "0 12px 28px -18px rgba(17, 19, 24, 0.35)",
            padding: "10px 14px",
            fontSize: 11,
            fontFamily: "var(--font-mono)",
            width: 175,
          },
        });
      });
    });

    const edges: Edge[] = impact.graph.edges.map((e) => ({
      id: e.id,
      source: e.source,
      target: e.target,
      animated: e.kind === "api_call",
      style: {
        stroke: e.confidence === "inferred" ? "#d97706" : "#8a8f9e",
        strokeWidth: 1.5,
        strokeDasharray: e.confidence === "inferred" ? "4 3" : undefined,
      },
      markerEnd: {
        type: MarkerType.ArrowClosed,
        color: e.confidence === "inferred" ? "#d97706" : "#8a8f9e",
      },
    }));

    return { rfNodes: nodes, rfEdges: edges };
  }, [impact, theme]);

  function copyChecklistMarkdown() {
    if (!impact) return;
    const md = [
      `# Change Impact Checklist: ${impact.targetFile.path}`,
      "",
      ...impact.checklist.map(
        (c) => `- [${checkedItems.has(c.id) ? "x" : " "}] **[${c.priority.toUpperCase()}] ${c.category}:** \`${c.filePath}\` — ${c.action}`
      ),
    ].join("\n");
    navigator.clipboard.writeText(md).then(() => {
      setCopiedChecklist(true);
      setTimeout(() => setCopiedChecklist(false), 1500);
    });
  }

  return (
    <div className="rl-view mx-auto w-full max-w-6xl space-y-8 px-4 py-8 sm:px-6 sm:py-10">
      <header className="flex flex-col justify-between gap-5 px-1 pt-2 sm:flex-row sm:items-end sm:px-2">
        <div>
          <p className="rl-eyebrow text-[11px] font-semibold uppercase tracking-[0.18em] text-[var(--text-muted)] flex items-center gap-2">
            <GitCompareArrows className="h-3.5 w-3.5 text-[var(--accent)]" aria-hidden="true" />
            Change radius
          </p>
          <h1 className="rl-display mt-3 text-4xl font-semibold tracking-tight text-[var(--text-primary)] sm:text-5xl">
            Impact Analysis
          </h1>
          <p className="mt-4 max-w-2xl text-sm leading-6 text-[var(--text-secondary)]">
            Advisory static dependency analysis — never modifies repository files.
          </p>
        </div>

        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <select
            value={selectedPath}
            onChange={(e) => setSelectedPath(e.target.value)}
            aria-label="Select file for impact analysis"
            style={{ width: "auto", maxWidth: "20rem" }}
            className="rl-input min-w-0 rounded-full font-mono text-xs"
          >
            {files.map((f) => (
              <option key={f.path} value={f.path}>
                {f.path}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => setShowChecklist(true)}
            disabled={!impact}
            className="rl-btn rl-btn-primary shrink-0 disabled:opacity-50"
          >
            <CheckSquare className="h-3.5 w-3.5" />
            Generate Change Checklist
          </button>
        </div>
      </header>

      {loading ? (
        <div className="rl-panel flex items-center justify-center gap-2.5 rounded-3xl bg-[var(--bg-surface)] text-sm text-[var(--text-muted)]">
          <Loader2 className="h-4 w-4 animate-spin text-[var(--accent)]" />
          Computing dependency graph…
        </div>
      ) : !impact ? (
        <p className="rl-panel rounded-3xl bg-[var(--bg-surface)] text-center text-sm leading-6 text-[var(--text-muted)]">Select a file to inspect its impact radius.</p>
      ) : (
        <>
          {/* Summary */}
          <div className="rl-panel rounded-3xl bg-[var(--bg-surface)]">
            <p className="max-w-3xl text-base leading-7 text-[var(--text-secondary)]">{impact.summary}</p>
            <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded-3xl bg-[var(--bg-subtle)] p-5">
                <p className="rl-eyebrow text-[11px] font-semibold uppercase tracking-[0.18em] text-[var(--text-muted)]">Direct Imports</p>
                <p className="rl-display mt-2 font-mono text-3xl font-semibold text-[var(--text-primary)]">
                  {impact.directImports.length}
                </p>
              </div>
              <div className="rounded-3xl bg-[var(--bg-subtle)] p-5">
                <p className="rl-eyebrow text-[11px] font-semibold uppercase tracking-[0.18em] text-[var(--text-muted)]">Direct Dependents</p>
                <p className="rl-display mt-2 font-mono text-3xl font-semibold text-amber-600 dark:text-amber-400">
                  {impact.directDependents.length}
                </p>
              </div>
              <div className="rounded-3xl bg-[var(--bg-subtle)] p-5">
                <p className="rl-eyebrow text-[11px] font-semibold uppercase tracking-[0.18em] text-[var(--text-muted)]">Indirect Dependents</p>
                <p className="rl-display mt-2 font-mono text-3xl font-semibold text-[var(--text-secondary)]">
                  {impact.indirectDependents.length}
                </p>
              </div>
              <div className="rounded-3xl bg-[var(--bg-subtle)] p-5">
                <p className="rl-eyebrow text-[11px] font-semibold uppercase tracking-[0.18em] text-[var(--text-muted)]">Associated Tests</p>
                <p className="rl-display mt-2 font-mono text-3xl font-semibold text-emerald-600 dark:text-emerald-400">
                  {impact.associatedTests.length}
                </p>
              </div>
            </div>
          </div>

          {/* Interactive Impact Graph */}
          <div className="rl-panel rl-panel-flush h-[420px] overflow-hidden rounded-3xl bg-[var(--bg-surface)]">
            <ReactFlow
              key={impact.targetFile.path}
              nodes={rfNodes}
              edges={rfEdges}
              fitView
              fitViewOptions={{ padding: 0.24 }}
              minZoom={0.2}
              maxZoom={2}
              onNodeClick={(_evt, node) => onOpenFile(node.id)}
              proOptions={{ hideAttribution: true }}
            >
              <Background gap={18} size={1} color={theme === "dark" ? "#1e2230" : "#dde2ee"} />
              <Controls showInteractive={false} />
            </ReactFlow>
          </div>

          {/* Dependency Breakdown Lists */}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="rl-panel rounded-3xl bg-[var(--bg-surface)]">
              <h2 className="mb-4 text-[11px] font-semibold uppercase tracking-[0.18em] text-amber-600 dark:text-amber-400">
                Directly Affected Files ({impact.directDependents.length})
              </h2>
              {impact.directDependents.length === 0 ? (
                <p className="text-sm leading-6 text-[var(--text-muted)]">No direct dependents detected.</p>
              ) : (
                <ul className="space-y-3">
                  {impact.directDependents.map((d) => (
                    <li key={d.path} className="rounded-3xl bg-[var(--bg-subtle)] p-4 text-xs">
                      <button
                        type="button"
                        onClick={() => onOpenFile(d.path, d.line ?? undefined)}
                        className={`flex items-center gap-1.5 break-all rounded-full text-left font-mono text-xs font-semibold text-[var(--accent)] hover:underline ${focusRing}`}
                      >
                        <FileCode2 className="h-3.5 w-3.5" />
                        {d.path}
                      </button>
                      <p className="mt-2 text-[11px] leading-5 text-[var(--text-muted)]">
                        {d.evidence} · <span className="ml-1 inline-flex rounded-full bg-[var(--bg-surface)] px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-[var(--text-secondary)]">{d.confidence}</span>
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="rl-panel rounded-3xl bg-[var(--bg-surface)]">
              <h2 className="rl-eyebrow text-[11px] font-semibold uppercase tracking-[0.18em] text-[var(--text-muted)] mb-4">
                Indirect / Transitive ({impact.indirectDependents.length}) &amp; Tests ({impact.associatedTests.length})
              </h2>
              <ul className="space-y-3">
                {impact.associatedTests.map((t) => (
                  <li key={t.path} className="rounded-3xl bg-emerald-500/10 p-4 text-xs">
                    <button
                      type="button"
                      onClick={() => onOpenFile(t.path)}
                      className={`break-all rounded-full text-left font-mono text-xs font-semibold text-emerald-700 hover:underline dark:text-emerald-300 ${focusRing}`}
                    >
                      [TEST] {t.path}
                    </button>
                    <p className="mt-2 text-[11px] leading-5 text-[var(--text-muted)]">{t.evidence}</p>
                  </li>
                ))}
                {impact.indirectDependents.map((ind) => (
                  <li key={ind.path} className="rounded-3xl bg-[var(--bg-subtle)] p-4 text-xs">
                    <button
                      type="button"
                      onClick={() => onOpenFile(ind.path)}
                      className={`break-all rounded-full text-left font-mono text-xs font-semibold text-[var(--accent)] hover:underline ${focusRing}`}
                    >
                      {ind.path}
                    </button>
                    <p className="mt-2 text-[11px] leading-5 text-[var(--text-muted)]">
                      Indirect via {ind.via} (depth {ind.depth}, inferred)
                    </p>
                  </li>
                ))}
                {impact.associatedTests.length === 0 && impact.indirectDependents.length === 0 && (
                  <p className="text-sm leading-6 text-[var(--text-muted)]">None detected.</p>
                )}
              </ul>
            </div>
          </div>

          {/* Change Checklist */}
          {showChecklist && (
            <section className="rl-panel rounded-3xl bg-[var(--bg-surface)]">
              <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-lg font-semibold tracking-tight text-[var(--text-primary)]">
                  Change Inspection Checklist ({checkedItems.size}/{impact.checklist.length})
                </h2>
                <button
                  type="button"
                  onClick={copyChecklistMarkdown}
                  className="rl-chip shrink-0"
                >
                  {copiedChecklist ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
                  Copy as Markdown
                </button>
              </div>
              <ul className="space-y-3">
                {impact.checklist.map((item) => {
                  const checked = checkedItems.has(item.id);
                  return (
                    <li
                      key={item.id}
                      className="flex items-start gap-3 rounded-3xl bg-[var(--bg-subtle)] p-4 text-xs"
                    >
                      <button
                        type="button"
                        role="checkbox"
                        aria-checked={checked}
                        aria-label={`Mark ${item.category} ${item.filePath} as inspected`}
                        onClick={() =>
                          setCheckedItems((prev) => {
                            const next = new Set(prev);
                            if (next.has(item.id)) next.delete(item.id);
                            else next.add(item.id);
                            return next;
                          })
                        }
                        className={`mt-0.5 shrink-0 rounded-full p-1 text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--accent)] ${focusRing}`}
                      >
                        {checked ? (
                          <CheckSquare className="h-4 w-4 text-emerald-500" />
                        ) : (
                          <Square className="h-4 w-4" />
                        )}
                      </button>
                      <div className={checked ? "opacity-60 line-through" : ""}>
                        <span className="text-[13px] font-semibold text-[var(--text-primary)]">{item.category}:</span>{" "}
                        <button
                          type="button"
                          onClick={() => onOpenFile(item.filePath)}
                          className={`break-all rounded-full text-left font-mono text-xs font-semibold text-[var(--accent)] hover:underline ${focusRing}`}
                        >
                          {item.filePath}
                        </button>
                        <p className="mt-1.5 text-[11px] leading-5 text-[var(--text-secondary)]">{item.action}</p>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
        </>
      )}
    </div>
  );
}
