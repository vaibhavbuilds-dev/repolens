"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  BookOpen,
  Download,
  FilePlus2,
  Loader2,
  Search,
} from "lucide-react";
import { MarkdownRenderer } from "../MarkdownRenderer";
import type { DocIssue } from "@/lib/types";

const focusRing =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--accent)]";

interface DocFileItem {
  id: string;
  path: string;
  name: string;
  lineCount: number;
  size: number;
  content: string;
}

interface GeneratedDocItem {
  id: string;
  kind: string;
  title: string;
  content: string;
  revision: string | null;
  createdAt: string;
}

export function DocsView({
  projectId,
  onOpenFile,
}: {
  projectId: string;
  onOpenFile: (path: string, line?: number) => void;
}) {
  const [docFiles, setDocFiles] = useState<DocFileItem[]>([]);
  const [docIssues, setDocIssues] = useState<DocIssue[]>([]);
  const [generatedDocs, setGeneratedDocs] = useState<GeneratedDocItem[]>([]);
  const [search, setSearch] = useState("");
  const [selectedDoc, setSelectedDoc] = useState<{ kind: "repo" | "generated"; id: string } | null>(null);
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);

  const loadDocs = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/projects/${projectId}/docs`);
      const data = (await res.json()) as {
        docFiles?: DocFileItem[];
        docIssues?: DocIssue[];
        generatedDocs?: GeneratedDocItem[];
      };
      const files = data.docFiles ?? [];
      setDocFiles(files);
      setDocIssues(data.docIssues ?? []);
      setGeneratedDocs(data.generatedDocs ?? []);
      setSelectedDoc((prev) =>
        prev ?? (files[0] ? { kind: "repo", id: files[0].id } : null)
      );
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    loadDocs();
  }, [loadDocs]);

  async function handleGenerateDoc() {
    if (generating) return;
    setGenerating(true);
    try {
      const res = await fetch(`/api/projects/${projectId}/docs/generate`, {
        method: "POST",
      });
      const data = (await res.json()) as { doc?: GeneratedDocItem };
      if (res.ok && data.doc) {
        setGeneratedDocs((prev) => [data.doc!, ...prev]);
        setSelectedDoc({ kind: "generated", id: data.doc.id });
      }
    } finally {
      setGenerating(false);
    }
  }

  function handleDownload(title: string, content: string) {
    const blob = new Blob([content], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.md`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const filteredRepoDocs = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return docFiles;
    return docFiles.filter(
      (d) => d.path.toLowerCase().includes(q) || d.content.toLowerCase().includes(q)
    );
  }, [docFiles, search]);

  const activeContent = useMemo(() => {
    if (!selectedDoc) return null;
    if (selectedDoc.kind === "repo") {
      const d = docFiles.find((x) => x.id === selectedDoc.id);
      return d ? { title: d.path, content: d.content, generated: false, revision: null } : null;
    }
    const g = generatedDocs.find((x) => x.id === selectedDoc.id);
    return g ? { title: g.title, content: g.content, generated: true, revision: g.revision } : null;
  }, [selectedDoc, docFiles, generatedDocs]);

  if (loading) {
    return (
      <div className="flex h-full items-center justify-center gap-2.5 text-sm text-[var(--text-muted)]">
        <Loader2 className="h-4 w-4 animate-spin text-[var(--accent)]" />
        Loading project documentation…
      </div>
    );
  }

  return (
    <div className="rl-view mx-auto w-full max-w-6xl space-y-8 px-4 py-8 sm:px-6 sm:py-10">
      <header className="flex flex-col justify-between gap-5 px-1 pt-2 sm:flex-row sm:items-end sm:px-2">
        <div>
          <p className="rl-eyebrow text-[11px] font-semibold uppercase tracking-[0.18em] text-[var(--text-muted)] flex items-center gap-2">
            <BookOpen className="h-3.5 w-3.5 text-[var(--accent)]" aria-hidden="true" />
            Knowledge
          </p>
          <h1 className="rl-display mt-3 text-4xl font-semibold tracking-tight text-[var(--text-primary)] sm:text-5xl">
            Documentation &amp; Project Knowledge
          </h1>
          <p className="mt-4 max-w-2xl text-sm leading-6 text-[var(--text-secondary)]">
            Search repo docs, verify referenced paths/scripts against code, and generate downloadable Markdown documentation.
          </p>
        </div>

        <button
          type="button"
          onClick={handleGenerateDoc}
          disabled={generating}
          className="rl-btn rl-btn-primary shrink-0 disabled:opacity-50"
        >
          {generating ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FilePlus2 className="h-3.5 w-3.5" />}
          Generate Documentation
        </button>
      </header>

      {/* Potentially Outdated Documentation Alerts */}
      {docIssues.length > 0 && (
        <section className="rounded-3xl bg-amber-500/10 p-5 sm:p-6">
          <h2 className="mb-4 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.18em] text-amber-700 dark:text-amber-300">
            <AlertTriangle className="h-4 w-4" />
            Potentially Outdated References ({docIssues.length})
          </h2>
          <div className="space-y-3">
            {docIssues.map((issue) => (
              <div
                key={issue.id}
                className="rounded-3xl bg-[var(--bg-surface)] p-4 text-xs sm:p-5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[13px] font-medium leading-5 text-[var(--text-primary)]">{issue.message}</span>
                  <button
                    type="button"
                    onClick={() => onOpenFile(issue.docPath, issue.line)}
                    className={`shrink-0 rounded-full bg-[var(--bg-subtle)] px-3 py-1.5 font-mono text-[11px] font-medium text-[var(--accent)] transition-colors hover:bg-[var(--bg-hover)] hover:underline ${focusRing}`}
                  >
                    {issue.docPath}:{issue.line}
                  </button>
                </div>
                <pre className="mt-3 whitespace-pre-wrap break-words rounded-2xl bg-[var(--bg-subtle)] px-4 py-3 font-mono text-[11px] leading-5 text-[var(--text-secondary)]">
                  {issue.excerpt}
                </pre>
              </div>
            ))}
          </div>
        </section>
      )}

      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-4">
        {/* Sidebar list */}
        <aside className="rl-panel space-y-6 rounded-3xl bg-[var(--bg-surface)] lg:sticky lg:top-6 lg:col-span-1">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search docs…"
              aria-label="Search documentation"
              style={{ paddingLeft: "2.25rem" }}
              className="rl-input rounded-full text-xs"
            />
          </div>

          <div>
            <h3 className="rl-eyebrow text-[11px] font-semibold uppercase tracking-[0.18em] text-[var(--text-muted)] mb-3">
              Repository Docs ({filteredRepoDocs.length})
            </h3>
            {filteredRepoDocs.length === 0 ? (
              <p className="text-xs leading-5 text-[var(--text-muted)]">No matching docs.</p>
            ) : (
              <ul className="space-y-1">
                {filteredRepoDocs.map((d) => (
                  <li key={d.id}>
                    <button
                      type="button"
                      aria-current={selectedDoc?.kind === "repo" && selectedDoc.id === d.id ? "true" : undefined}
                      onClick={() => setSelectedDoc({ kind: "repo", id: d.id })}
                      className={`w-full truncate rounded-full px-3.5 py-2 text-left font-mono text-[11px] transition-colors ${
                        selectedDoc?.kind === "repo" && selectedDoc.id === d.id
                          ? "bg-[var(--bg-subtle)] font-semibold text-[var(--accent)] shadow-[inset_2px_0_0_var(--accent)]"
                          : "text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
                      } ${focusRing}`}
                    >
                      {d.path}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {generatedDocs.length > 0 && (
            <div>
              <h3 className="rl-eyebrow text-[11px] font-semibold uppercase tracking-[0.18em] text-[var(--text-muted)] mb-3">
                Generated Snapshots ({generatedDocs.length})
              </h3>
              <ul className="space-y-1">
                {generatedDocs.map((g) => (
                  <li key={g.id}>
                    <button
                      type="button"
                      aria-current={selectedDoc?.kind === "generated" && selectedDoc.id === g.id ? "true" : undefined}
                      onClick={() => setSelectedDoc({ kind: "generated", id: g.id })}
                      className={`w-full truncate rounded-full px-3.5 py-2 text-left text-[11px] transition-colors ${
                        selectedDoc?.kind === "generated" && selectedDoc.id === g.id
                          ? "bg-[var(--bg-subtle)] font-semibold text-[var(--accent)] shadow-[inset_2px_0_0_var(--accent)]"
                          : "text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
                      } ${focusRing}`}
                    >
                      {g.title}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </aside>

        {/* Viewer */}
        <div className="rl-panel min-w-0 rounded-3xl bg-[var(--bg-surface)] lg:col-span-3">
          {!activeContent ? (
            <p className="py-16 text-center text-sm leading-6 text-[var(--text-muted)]">
              Select a document on the left or click &ldquo;Generate Documentation&rdquo; to create a snapshot.
            </p>
          ) : (
            <>
              <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
                <div className="flex min-w-0 flex-wrap items-center gap-2.5">
                  <span className="break-all font-mono text-sm font-semibold text-[var(--text-primary)]">{activeContent.title}</span>
                  {activeContent.generated && (
                    <span className="inline-flex items-center rounded-full bg-[var(--accent-subtle)] px-2.5 py-1 text-[11px] font-semibold text-[var(--accent)]">
                      Generated Content {activeContent.revision ? `(${activeContent.revision})` : ""}
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => handleDownload(activeContent.title, activeContent.content)}
                  className="rl-chip shrink-0"
                >
                  <Download className="h-3.5 w-3.5" />
                  Download .md
                </button>
              </div>
              <MarkdownRenderer content={activeContent.content} onOpenFile={onOpenFile} />
            </>
          )}
        </div>
      </div>
    </div>
  );
}
