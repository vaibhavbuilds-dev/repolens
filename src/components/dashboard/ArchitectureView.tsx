"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Background,
  Controls,
  Handle,
  MarkerType,
  MiniMap,
  Position,
  ReactFlow,
  type Edge,
  type Node,
  type NodeProps,
  useReactFlow,
  ReactFlowProvider,
} from "@xyflow/react";
import {
  Eye,
  EyeOff,
  FileCode2,
  GitCompareArrows,
  Loader2,
  Maximize2,
  Search,
  X,
} from "lucide-react";
import type { ArchitectureEdge, ArchitectureNode } from "@/lib/types";
import { useTheme } from "../ThemeProvider";

/* Category colour is rationed to a small dot (and the minimap);
   the card itself stays calm and neutral. */
const CATEGORY_STYLE: Record<
  string,
  { color: string; label: string; badgeBg: string }
> = {
  frontend: { color: "#3b82f6", label: "Frontend", badgeBg: "rgba(59,130,246,0.14)" },
  entry: { color: "#8b5cf6", label: "Entry Point", badgeBg: "rgba(139,92,246,0.14)" },
  api: { color: "#10b981", label: "API Route", badgeBg: "rgba(16,185,129,0.14)" },
  middleware: { color: "#14b8a6", label: "Middleware", badgeBg: "rgba(20,184,166,0.14)" },
  controller: { color: "#06b6d4", label: "Controller", badgeBg: "rgba(6,182,212,0.14)" },
  service: { color: "#f59e0b", label: "Service", badgeBg: "rgba(245,158,11,0.14)" },
  model: { color: "#ec4899", label: "Model", badgeBg: "rgba(236,72,153,0.14)" },
  database: { color: "#6366f1", label: "Database / Ext", badgeBg: "rgba(99,102,241,0.14)" },
  config: { color: "#64748b", label: "Config", badgeBg: "rgba(100,116,139,0.14)" },
  util: { color: "#94a3b8", label: "Utility", badgeBg: "rgba(148,163,184,0.14)" },
  other: { color: "#71717a", label: "Module", badgeBg: "rgba(113,113,122,0.14)" },
};

const focusRing =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg-canvas)]";

interface ArchNodeData extends Record<string, unknown> {
  raw: ArchitectureNode;
  dimmed: boolean;
  selected: boolean;
  relation: "none" | "selected" | "upstream" | "downstream";
}

function CustomArchNode({ data }: NodeProps<Node<ArchNodeData>>) {
  const { raw, dimmed, relation } = data;
  const meta = CATEGORY_STYLE[raw.category] ?? CATEGORY_STYLE.other;
  /* Selected = accent, upstream = amber, downstream = green.
     External nodes keep a dashed outline (inferred/external evidence). */
  const ring =
    relation === "selected"
      ? "ring-2 ring-[var(--accent)] shadow-lg"
      : relation === "upstream"
        ? "ring-2 ring-amber-500/80"
        : relation === "downstream"
          ? "ring-2 ring-emerald-500/80"
          : "ring-1 ring-[var(--border-default)]";

  return (
    <div
      style={{ opacity: dimmed ? 0.25 : 1 }}
      className={`w-[196px] rounded-2xl bg-[var(--bg-surface)] px-3.5 py-3 shadow-sm transition-[opacity,box-shadow] ${
        raw.isExternal ? "border border-dashed border-[var(--border-strong)]" : ""
      } ${ring}`}
    >
      <Handle type="target" position={Position.Left} className="!h-2 !w-2 !bg-[var(--border-strong)]" />
      <div className="flex items-center justify-between gap-1.5">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--bg-subtle)] px-2 py-0.5 text-[9px] font-semibold uppercase tracking-[0.08em] text-[var(--text-secondary)]">
          <span
            className="h-1.5 w-1.5 shrink-0 rounded-full"
            style={{ backgroundColor: meta.color }}
            aria-hidden="true"
          />
          {raw.isExternal ? "External" : meta.label}
        </span>
        {raw.symbolCount > 0 && (
          <span className="font-mono text-[9px] text-[var(--text-muted)]">
            {raw.symbolCount} sym
          </span>
        )}
      </div>
      <p className="mt-2 truncate font-mono text-[11px] font-semibold text-[var(--text-primary)]">
        {raw.label}
      </p>
      {!raw.isExternal && (
        <p className="mt-0.5 truncate text-[9px] text-[var(--text-muted)]">
          {raw.path.includes("/") ? raw.path.slice(0, raw.path.lastIndexOf("/")) : "/"}
        </p>
      )}
      <Handle type="source" position={Position.Right} className="!h-2 !w-2 !bg-[var(--border-strong)]" />
    </div>
  );
}

const nodeTypes = { archNode: CustomArchNode };

function ArchitectureInner({
  projectId,
  onOpenFile,
  onOpenImpact,
}: {
  projectId: string;
  onOpenFile: (path: string, line?: number) => void;
  onOpenImpact: (path: string) => void;
}) {
  const { theme } = useTheme();
  const { fitView } = useReactFlow();

  const [rawNodes, setRawNodes] = useState<ArchitectureNode[]>([]);
  const [rawEdges, setRawEdges] = useState<ArchitectureEdge[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [showExternal, setShowExternal] = useState(true);
  const [hiddenCategories, setHiddenCategories] = useState<Set<string>>(new Set());
  const [selectedId, setSelectedId] = useState<string | null>(null);

  useEffect(() => {
    setLoading(true);
    fetch(`/api/projects/${projectId}/architecture?external=${showExternal}`)
      .then((r) => r.json())
      .then((data: { nodes?: ArchitectureNode[]; edges?: ArchitectureEdge[] }) => {
        setRawNodes(data.nodes ?? []);
        setRawEdges(data.edges ?? []);
      })
      .finally(() => setLoading(false));
  }, [projectId, showExternal]);

  const availableCategories = useMemo(
    () => Array.from(new Set(rawNodes.map((n) => n.category))).sort(),
    [rawNodes]
  );

  const toggleCategory = (cat: string) => {
    setHiddenCategories((prev) => {
      const next = new Set(prev);
      if (next.has(cat)) next.delete(cat);
      else next.add(cat);
      return next;
    });
  };

  // Compute direct upstream & downstream sets when a node is selected
  const { upstreamIds, downstreamIds, visibleNodes, visibleEdges } = useMemo(() => {
    const query = search.trim().toLowerCase();
    const filtered = rawNodes.filter((n) => {
      if (hiddenCategories.has(n.category)) return false;
      return true;
    });
    const visibleIds = new Set(filtered.map((n) => n.id));
    const vEdges = rawEdges.filter((e) => visibleIds.has(e.source) && visibleIds.has(e.target));

    const up = new Set<string>();
    const down = new Set<string>();
    if (selectedId) {
      for (const e of vEdges) {
        if (e.target === selectedId) up.add(e.source);
        if (e.source === selectedId) down.add(e.target);
      }
    }

    // Deterministic layered layout
    const byLayer = new Map<number, ArchitectureNode[]>();
    for (const n of filtered) {
      const list = byLayer.get(n.layer) ?? [];
      list.push(n);
      byLayer.set(n.layer, list);
    }
    const sortedLayers = Array.from(byLayer.keys()).sort((a, b) => a - b);

    const rfNodes: Node<ArchNodeData>[] = [];
    sortedLayers.forEach((lk, col) => {
      const items = (byLayer.get(lk) ?? []).sort((a, b) => a.label.localeCompare(b.label));
      items.forEach((n, row) => {
        const matchesSearch =
          !query || n.label.toLowerCase().includes(query) || n.path.toLowerCase().includes(query);
        const isConnected =
          !selectedId || n.id === selectedId || up.has(n.id) || down.has(n.id);
        const relation: ArchNodeData["relation"] =
          n.id === selectedId
            ? "selected"
            : up.has(n.id)
              ? "upstream"
              : down.has(n.id)
                ? "downstream"
                : "none";

        rfNodes.push({
          id: n.id,
          type: "archNode",
          position: { x: col * 262 + 28, y: row * 102 + 28 },
          data: {
            raw: n,
            dimmed: !matchesSearch || !isConnected,
            selected: n.id === selectedId,
            relation,
          },
        });
      });
    });

    const rfEdges: Edge[] = vEdges.map((e) => {
      const touchesSelection =
        !selectedId || e.source === selectedId || e.target === selectedId;
      /* Evidence semantics: solid = verified, amber dashed = inferred.
         Green is reserved for API calls; everything else stays neutral. */
      const inferred = e.confidence === "inferred";
      const stroke = inferred
        ? theme === "dark"
          ? "#f59e0b"
          : "#d97706"
        : e.kind === "api_call"
          ? "#10b981"
          : theme === "dark"
            ? "#52525b"
            : "#a1a1aa";
      return {
        id: e.id,
        source: e.source,
        target: e.target,
        animated: e.kind === "api_call" && touchesSelection,
        label: e.kind === "api_call" ? "API" : inferred ? "inferred" : undefined,
        labelStyle: { fontSize: 9, fill: theme === "dark" ? "#a1a1aa" : "#52525b" },
        style: {
          stroke,
          strokeWidth: touchesSelection && selectedId ? 2.2 : e.kind === "api_call" ? 2 : 1.25,
          strokeDasharray: inferred ? "5 4" : undefined,
          opacity: touchesSelection ? 1 : 0.14,
        },
        markerEnd: { type: MarkerType.ArrowClosed, color: stroke },
      };
    });

    return {
      upstreamIds: up,
      downstreamIds: down,
      visibleNodes: rfNodes,
      visibleEdges: rfEdges,
    };
  }, [rawNodes, rawEdges, search, hiddenCategories, selectedId, theme]);

  const selectedNode = useMemo(
    () => rawNodes.find((n) => n.id === selectedId) ?? null,
    [rawNodes, selectedId]
  );

  const handleFitView = useCallback(() => {
    fitView({ padding: 0.18, duration: 250 });
  }, [fitView]);

  if (loading) {
    return (
      <div className="flex h-full items-center justify-center gap-2.5 px-6 text-sm text-[var(--text-muted)]">
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
        Building architecture graph from extracted dependencies…
      </div>
    );
  }

  if (rawNodes.length === 0) {
    return (
      <div className="mx-auto flex h-full w-full max-w-2xl items-center px-4 py-8 sm:px-6">
        <div className="rl-panel w-full text-center">
          <p className="rl-eyebrow text-[11px] font-semibold uppercase tracking-[0.18em] text-[var(--text-muted)]">
            Architecture
          </p>
          <p className="mt-3 text-lg font-semibold tracking-tight text-[var(--text-primary)]">
            Insufficient dependency evidence for an architecture graph.
          </p>
          <p className="mx-auto mt-2 max-w-md text-xs leading-relaxed text-[var(--text-muted)]">
            RepoLens only renders nodes and edges derived from real imports, routes, and configuration files.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col">
      {/* Toolbar — pill search, pill actions, pill category filters */}
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 px-4 pb-3 pt-5 sm:px-6">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-48 sm:w-56">
            <Search
              className="pointer-events-none absolute left-3.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]"
              aria-hidden="true"
            />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search nodes…"
              aria-label="Search nodes"
              style={{ paddingLeft: "2.5rem", paddingTop: "0.55rem", paddingBottom: "0.55rem", fontSize: 13 }}
              className={`rl-input ${focusRing}`}
            />
          </div>
          <button
            type="button"
            aria-pressed={showExternal}
            onClick={() => setShowExternal((v) => !v)}
            style={
              showExternal
                ? { background: "var(--accent-subtle)", color: "var(--accent)" }
                : undefined
            }
            className={`rl-btn rl-btn-sm ${showExternal ? "" : "rl-btn-ghost"} ${focusRing}`}
          >
            {showExternal ? (
              <Eye className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            External Services
          </button>
          <button
            type="button"
            onClick={handleFitView}
            className={`rl-btn rl-btn-sm rl-btn-ghost ${focusRing}`}
          >
            <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
            Fit View
          </button>
          {selectedId && (
            <button
              type="button"
              onClick={() => setSelectedId(null)}
              className={`rl-btn rl-btn-sm rl-btn-ghost ${focusRing}`}
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
              Clear Focus
            </button>
          )}
        </div>

        {/* Layer filter pills (collapse/hide groups) */}
        <div className="flex flex-wrap items-center gap-1.5" aria-label="Filter by category">
          {availableCategories.map((cat) => {
            const meta = CATEGORY_STYLE[cat] ?? CATEGORY_STYLE.other;
            const hidden = hiddenCategories.has(cat);
            return (
              <button
                key={cat}
                type="button"
                aria-pressed={!hidden}
                onClick={() => toggleCategory(cat)}
                className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[11px] font-medium transition ${
                  hidden
                    ? "bg-transparent text-[var(--text-muted)] opacity-50 line-through"
                    : "bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                } ${focusRing}`}
              >
                <span
                  className="h-1.5 w-1.5 shrink-0 rounded-full"
                  style={{ backgroundColor: meta.color }}
                  aria-hidden="true"
                />
                {meta.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Graph canvas (most of the space) + detail panel */}
      <div className="relative flex min-h-0 flex-1 gap-3 px-3 pb-3 sm:gap-4 sm:px-4 sm:pb-4">
        <div className="rl-panel rl-panel-flush relative min-w-0 flex-1">
          <ReactFlow
            nodes={visibleNodes}
            edges={visibleEdges}
            nodeTypes={nodeTypes}
            onNodeClick={(_evt, node) => setSelectedId(node.id)}
            onPaneClick={() => setSelectedId(null)}
            fitView
            fitViewOptions={{ padding: 0.28 }}
            minZoom={0.2}
            maxZoom={2}
            proOptions={{ hideAttribution: true }}
          >
            <Background gap={24} size={1} color={theme === "dark" ? "#26262c" : "#e4e4e7"} />
            <Controls position="bottom-left" />
            <MiniMap
              position="top-right"
              pannable
              zoomable
              className="!h-24 !w-36 !overflow-hidden !rounded-2xl"
              nodeColor={(n) => {
                const raw = (n.data as ArchNodeData | undefined)?.raw;
                return CATEGORY_STYLE[raw?.category ?? "other"]?.color ?? "#64748b";
              }}
              nodeStrokeWidth={2}
              maskColor={theme === "dark" ? "rgba(9,9,11,0.6)" : "rgba(250,250,250,0.6)"}
            />
          </ReactFlow>

          {/* Legend — evidence semantics first */}
          <div className="pointer-events-none absolute bottom-4 left-16 hidden max-w-[calc(100%-5rem)] flex-wrap items-center gap-x-4 gap-y-1.5 rounded-full bg-[var(--bg-surface)]/95 px-4 py-2 text-[10px] text-[var(--text-secondary)] shadow-sm backdrop-blur sm:flex">
            <span className="flex items-center gap-1.5">
              <span className="inline-block h-0.5 w-5 rounded-full bg-zinc-400" aria-hidden="true" />
              Solid · Verified
            </span>
            <span className="flex items-center gap-1.5">
              <span className="inline-block w-5 border-t-2 border-dashed border-amber-500" aria-hidden="true" />
              Dashed · Inferred
            </span>
            <span className="flex items-center gap-1.5">
              <span className="inline-block h-0.5 w-5 rounded-full bg-emerald-500" aria-hidden="true" />
              API Call
            </span>
            <span className="flex items-center gap-1.5">
              <span className="inline-block h-2 w-2 rounded-full ring-2 ring-amber-500" aria-hidden="true" />
              Upstream
            </span>
            <span className="flex items-center gap-1.5">
              <span className="inline-block h-2 w-2 rounded-full ring-2 ring-emerald-500" aria-hidden="true" />
              Downstream
            </span>
          </div>
        </div>

        {/* Side inspector */}
        {selectedNode && (
          <aside className="rl-panel absolute inset-y-0 right-3 z-20 w-80 max-w-[90vw] overflow-y-auto shadow-xl sm:right-4 md:static md:w-80 md:shrink-0 md:shadow-none">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="rl-eyebrow text-[11px] font-semibold uppercase tracking-[0.18em] text-[var(--text-muted)]">
                  {selectedNode.isExternal ? "External Service" : selectedNode.category}
                </p>
                <h3 className="mt-2 truncate font-mono text-base font-semibold tracking-tight text-[var(--text-primary)]">
                  {selectedNode.label}
                </h3>
                {!selectedNode.isExternal && (
                  <p className="mt-1 break-all font-mono text-[11px] leading-relaxed text-[var(--text-muted)]">
                    {selectedNode.path}
                  </p>
                )}
              </div>
              <button
                type="button"
                aria-label="Close inspector"
                onClick={() => setSelectedId(null)}
                className={`shrink-0 rounded-full bg-[var(--bg-subtle)] p-1.5 text-[var(--text-muted)] transition hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] ${focusRing}`}
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <p className="mt-4 text-xs leading-relaxed text-[var(--text-secondary)]">
              {selectedNode.description}
            </p>

            {!selectedNode.isExternal && (
              <div className="mt-5 flex gap-2">
                <button
                  type="button"
                  onClick={() => onOpenFile(selectedNode.path)}
                  className={`rl-btn rl-btn-sm rl-btn-primary flex-1 ${focusRing}`}
                >
                  <FileCode2 className="h-3.5 w-3.5" aria-hidden="true" />
                  Open File
                </button>
                <button
                  type="button"
                  onClick={() => onOpenImpact(selectedNode.path)}
                  className={`rl-btn rl-btn-sm rl-btn-ghost flex-1 ${focusRing}`}
                >
                  <GitCompareArrows className="h-3.5 w-3.5" aria-hidden="true" />
                  Impact
                </button>
              </div>
            )}

            <div className="mt-7 space-y-6 text-xs">
              <div>
                <h4 className="rl-eyebrow mb-2.5 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-amber-600 dark:text-amber-400">
                  <span className="h-2 w-2 rounded-full ring-2 ring-amber-500" aria-hidden="true" />
                  Upstream / Used By ({upstreamIds.size})
                </h4>
                {upstreamIds.size === 0 ? (
                  <p className="text-[var(--text-muted)]">None detected in graph.</p>
                ) : (
                  <ul className="space-y-1.5">
                    {Array.from(upstreamIds).map((id) => (
                      <li key={id}>
                        <button
                          type="button"
                          onClick={() => setSelectedId(id)}
                          className={`max-w-full truncate rounded-full font-mono text-[11px] text-[var(--accent)] hover:underline ${focusRing}`}
                        >
                          {id}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div>
                <h4 className="rl-eyebrow mb-2.5 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-emerald-600 dark:text-emerald-400">
                  <span className="h-2 w-2 rounded-full ring-2 ring-emerald-500" aria-hidden="true" />
                  Downstream / Depends On ({downstreamIds.size})
                </h4>
                {downstreamIds.size === 0 ? (
                  <p className="text-[var(--text-muted)]">None detected in graph.</p>
                ) : (
                  <ul className="space-y-1.5">
                    {Array.from(downstreamIds).map((id) => (
                      <li key={id}>
                        <button
                          type="button"
                          onClick={() => setSelectedId(id)}
                          className={`max-w-full truncate rounded-full font-mono text-[11px] text-[var(--accent)] hover:underline ${focusRing}`}
                        >
                          {id}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              {selectedNode.symbols.length > 0 && (
                <div>
                  <h4 className="rl-eyebrow mb-2.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--text-muted)]">
                    Detected Symbols ({selectedNode.symbols.length})
                  </h4>
                  <ul className="space-y-1">
                    {selectedNode.symbols.map((s) => (
                      <li key={`${s.name}-${s.startLine}`}>
                        <button
                          type="button"
                          onClick={() => onOpenFile(selectedNode.path, s.startLine)}
                          className={`flex w-full items-center justify-between gap-3 rounded-full px-3 py-1.5 font-mono text-[11px] transition hover:bg-[var(--bg-subtle)] ${focusRing}`}
                        >
                          <span className="truncate text-[var(--text-primary)]">{s.name}</span>
                          <span className="shrink-0 text-[10px] text-[var(--text-muted)]">
                            {s.kind}:{s.startLine}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </aside>
        )}
      </div>
    </div>
  );
}

export function ArchitectureView(props: {
  projectId: string;
  onOpenFile: (path: string, line?: number) => void;
  onOpenImpact: (path: string) => void;
}) {
  return (
    <ReactFlowProvider>
      <ArchitectureInner {...props} />
    </ReactFlowProvider>
  );
}
