"use client";

import { useState } from "react";
import {
  AlertTriangle,
  ArrowUpRight,
  ChevronDown,
  ChevronRight,
  Compass,
  ExternalLink,
  FileCode2,
  FileText,
  Folder,
  GitBranch,
  Layers,
  Package,
  TestTube2,
} from "lucide-react";
import { formatRelativeDate } from "@/lib/utils";
import type { DashboardProject, DashboardTab } from "./types";

interface OverviewViewProps {
  project: DashboardProject;
  onOpenFile: (path: string, line?: number) => void;
  onNavigate: (tab: DashboardTab) => void;
}

const focusRing =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg-canvas)]";

export function OverviewView({ project, onOpenFile, onNavigate }: OverviewViewProps) {
  const [showExcluded, setShowExcluded] = useState(false);

  return (
    <div className="rl-view space-y-8 lg:space-y-10">
      {/* Hero header — editorial, borderless */}
      <header className="px-1 pt-2 sm:px-2">
        <p className="rl-eyebrow text-[11px] font-semibold uppercase tracking-[0.18em] text-[var(--text-muted)]">
          Project overview
        </p>
        <div className="mt-3 flex flex-col justify-between gap-6 md:flex-row md:items-end">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-3">
              <h1 className="rl-display break-words text-4xl font-semibold tracking-tight text-[var(--text-primary)] sm:text-5xl">
                {project.name}
              </h1>
              {project.primaryLanguage && (
                <span className="rl-chip">
                  {project.primaryLanguage}
                </span>
              )}
            </div>
            <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-[var(--text-muted)]">
              <span>Owner: {project.owner ?? "local"}</span>
              <span className="inline-flex items-center gap-1">
                <GitBranch className="h-3 w-3" aria-hidden="true" />
                {project.defaultBranch}
              </span>
              {project.commitHash && (
                <span className="font-mono">rev: {project.commitHash}</span>
              )}
              <span>Analysed {formatRelativeDate(project.lastAnalyzedAt)}</span>
              {project.repoUrl && (
                <a
                  href={project.repoUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={`inline-flex items-center gap-1 rounded-full font-medium text-[var(--accent)] hover:underline ${focusRing}`}
                >
                  GitHub
                  <ExternalLink className="h-3 w-3" aria-hidden="true" />
                </a>
              )}
            </div>
            <p className="mt-5 max-w-3xl text-base leading-relaxed text-[var(--text-secondary)]">
              {project.summary}
            </p>
          </div>

          <div className="flex shrink-0 flex-wrap gap-2.5">
            <button
              type="button"
              onClick={() => onNavigate("architecture")}
              className={`rl-btn rl-btn-primary ${focusRing}`}
            >
              <Layers className="h-4 w-4" aria-hidden="true" />
              View Architecture
            </button>
            <button
              type="button"
              onClick={() => onNavigate("ask")}
              className={`rl-btn rl-btn-ghost ${focusRing}`}
            >
              Ask RepoLens
            </button>
          </div>
        </div>
      </header>

      {/* Key metrics — borderless stat panels */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-5">
        {[
          { label: "Files Analysed", value: project.totalFiles, sub: `${project.excludedCount} excluded` },
          { label: "Folders", value: project.totalFolders, sub: `${project.totalLines.toLocaleString()} lines` },
          { label: "Symbols Indexed", value: project.counts.symbols, sub: "AST / structural" },
          { label: "Relationships", value: project.counts.dependencies, sub: "Verified & inferred" },
          { label: "Code Flows", value: project.counts.flows, sub: `${project.docIssues.length} doc alert(s)` },
        ].map((stat, idx) => (
          <div
            key={stat.label}
            className={`rl-panel ${
              idx === 4 ? "col-span-2 sm:col-span-1" : ""
            }`}
          >
            <p className="rl-eyebrow text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--text-muted)]">
              {stat.label}
            </p>
            <p className="rl-display mt-3 font-mono text-3xl font-semibold tracking-tight text-[var(--text-primary)]">
              {stat.value}
            </p>
            <p className="mt-1.5 text-xs text-[var(--text-muted)]">{stat.sub}</p>
          </div>
        ))}
      </div>

      {/* How this project works + language distribution */}
      <div className="grid grid-cols-1 gap-4 sm:gap-6 lg:grid-cols-3">
        <section className="rl-panel space-y-7 lg:col-span-2">
          <div>
            <p className="rl-eyebrow flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.18em] text-[var(--text-muted)]">
              <Compass className="h-3.5 w-3.5" aria-hidden="true" />
              Orientation
            </p>
            <h2 className="rl-section-title mt-2">
              How this project works
            </h2>
            <p className="mt-3 max-w-2xl text-sm leading-relaxed text-[var(--text-secondary)] sm:text-[15px]">
              {project.architectureSummary}
            </p>
          </div>

          {project.frameworks.length > 0 && (
            <div>
              <h3 className="rl-eyebrow mb-3 text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--text-muted)]">
                Detected Frameworks &amp; Tooling
              </h3>
              <div className="flex flex-wrap gap-2">
                {project.frameworks.map((fw) => (
                  <span
                    key={fw}
                    className="rl-chip"
                  >
                    {fw}
                  </span>
                ))}
              </div>
            </div>
          )}

          {project.metadata.externalServices && project.metadata.externalServices.length > 0 && (
            <div>
              <h3 className="rl-eyebrow mb-3 text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--text-muted)]">
                Detected Integrations &amp; External Services
              </h3>
              <div className="flex flex-wrap gap-2">
                {project.metadata.externalServices.map((svc) => (
                  <span
                    key={svc}
                    className="rl-chip"
                  >
                    <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--text-muted)]" aria-hidden="true" />
                    {svc}
                  </span>
                ))}
              </div>
            </div>
          )}

          {project.docIssues.length > 0 && (
            <button
              type="button"
              onClick={() => onNavigate("docs")}
              className={`flex w-full items-center justify-between gap-3 rounded-2xl bg-amber-500/10 px-5 py-3.5 text-left text-xs transition hover:bg-amber-500/15 ${focusRing}`}
            >
              <span className="flex items-center gap-2.5 text-amber-700 dark:text-amber-300">
                <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
                {project.docIssues.length} potentially outdated documentation reference(s) detected
              </span>
              <span className="shrink-0 font-medium text-amber-700 dark:text-amber-300">Inspect →</span>
            </button>
          )}
        </section>

        {/* Language distribution */}
        <section className="rl-panel">
          <p className="rl-eyebrow text-[11px] font-semibold uppercase tracking-[0.18em] text-[var(--text-muted)]">
            Composition
          </p>
          <h2 className="rl-section-title mt-2">
            Language Distribution
          </h2>
          <p className="mt-1 text-xs text-[var(--text-muted)]">Measured by indexed line count</p>

          {project.languages.length === 0 ? (
            <p className="mt-6 text-xs text-[var(--text-muted)]">No source languages detected.</p>
          ) : (
            <>
              <div className="mt-6 flex h-2 w-full gap-0.5 overflow-hidden rounded-full bg-[var(--bg-subtle)]">
                {project.languages.map((l) => (
                  <div
                    key={l.language}
                    className="h-full rounded-full"
                    style={{ width: `${Math.max(l.percentage, 1)}%`, backgroundColor: l.color }}
                    title={`${l.language}: ${l.percentage}%`}
                  />
                ))}
              </div>
              <ul className="mt-6 space-y-3">
                {project.languages.map((l) => (
                  <li key={l.language} className="flex items-center justify-between gap-3 text-xs">
                    <span className="flex min-w-0 items-center gap-2.5">
                      <span
                        className="h-2 w-2 shrink-0 rounded-full"
                        style={{ backgroundColor: l.color }}
                        aria-hidden="true"
                      />
                      <span className="truncate font-medium text-[var(--text-primary)]">{l.language}</span>
                    </span>
                    <span className="shrink-0 font-mono text-[var(--text-muted)]">
                      {l.percentage}% ({l.files}f)
                    </span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>
      </div>

      {/* Important starting points */}
      <section className="rl-panel">
        <p className="rl-eyebrow text-[11px] font-semibold uppercase tracking-[0.18em] text-[var(--text-muted)]">
          Start here
        </p>
        <h2 className="rl-section-title mt-2">
          Important Starting Points
        </h2>
        <p className="mt-1 text-xs text-[var(--text-muted)]">
          Click any file to open it directly in the File Explorer.
        </p>
        {project.entryPoints.length === 0 ? (
          <p className="mt-6 text-xs text-[var(--text-muted)]">No standard entry points detected.</p>
        ) : (
          <div className="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {project.entryPoints.map((ep) => (
              <button
                key={ep.path}
                type="button"
                onClick={() => onOpenFile(ep.path)}
                className={`group flex items-start justify-between gap-3 rounded-2xl bg-[var(--bg-subtle)] p-4 text-left transition hover:bg-[var(--bg-hover)] ${focusRing}`}
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <FileCode2 className="h-4 w-4 shrink-0 text-[var(--text-muted)]" aria-hidden="true" />
                    <span className="truncate font-mono text-xs font-medium text-[var(--text-primary)]">
                      {ep.path}
                    </span>
                  </div>
                  <p className="mt-1.5 text-[11px] leading-relaxed text-[var(--text-muted)]">{ep.reason}</p>
                </div>
                <ArrowUpRight
                  className="h-4 w-4 shrink-0 text-[var(--text-muted)] transition group-hover:text-[var(--accent)]"
                  aria-hidden="true"
                />
              </button>
            ))}
          </div>
        )}
      </section>

      {/* Config / tests / docs */}
      <div className="grid grid-cols-1 gap-4 sm:gap-6 md:grid-cols-3">
        <section className="rl-panel">
          <h3 className="rl-eyebrow mb-4 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--text-muted)]">
            <FileCode2 className="h-3.5 w-3.5" aria-hidden="true" />
            Configuration Files ({project.configFiles.length})
          </h3>
          {project.configFiles.length === 0 ? (
            <p className="text-xs text-[var(--text-muted)]">None detected</p>
          ) : (
            <ul className="space-y-2">
              {project.configFiles.slice(0, 10).map((f) => (
                <li key={f}>
                  <button
                    type="button"
                    onClick={() => onOpenFile(f)}
                    className={`max-w-full truncate rounded-full font-mono text-xs text-[var(--accent)] hover:underline ${focusRing}`}
                  >
                    {f}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="rl-panel">
          <h3 className="rl-eyebrow mb-4 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--text-muted)]">
            <TestTube2 className="h-3.5 w-3.5" aria-hidden="true" />
            Test Directories ({project.testDirs.length})
          </h3>
          {project.testDirs.length === 0 ? (
            <p className="text-xs text-[var(--text-muted)]">No test directories detected</p>
          ) : (
            <ul className="space-y-2">
              {project.testDirs.map((d) => (
                <li key={d} className="flex items-center gap-2 font-mono text-xs text-[var(--text-secondary)]">
                  <Folder className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" aria-hidden="true" />
                  <span className="truncate">{d}</span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="rl-panel">
          <h3 className="rl-eyebrow mb-4 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--text-muted)]">
            <FileText className="h-3.5 w-3.5" aria-hidden="true" />
            Documentation ({project.docFiles.length})
          </h3>
          {project.docFiles.length === 0 ? (
            <p className="text-xs text-[var(--text-muted)]">No documentation files detected</p>
          ) : (
            <ul className="space-y-2">
              {project.docFiles.slice(0, 10).map((f) => (
                <li key={f}>
                  <button
                    type="button"
                    onClick={() => onOpenFile(f)}
                    className={`max-w-full truncate rounded-full font-mono text-xs text-[var(--accent)] hover:underline ${focusRing}`}
                  >
                    {f}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {/* Important dependencies */}
      {project.dependencies.length > 0 && (
        <section className="rl-panel">
          <p className="rl-eyebrow flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.18em] text-[var(--text-muted)]">
            <Package className="h-3.5 w-3.5" aria-hidden="true" />
            Packages
          </p>
          <h2 className="rl-section-title mt-2">
            Important Dependencies ({project.dependencies.length})
          </h2>
          <div className="mt-6 overflow-x-auto rounded-2xl bg-[var(--bg-canvas)]">
            <table className="w-full min-w-[560px] text-left text-xs">
              <thead className="text-[var(--text-muted)]">
                <tr>
                  <th className="px-4 py-3 font-medium">Package</th>
                  <th className="px-4 py-3 font-medium">Version</th>
                  <th className="px-4 py-3 font-medium">Scope</th>
                  <th className="px-4 py-3 font-medium">Ecosystem</th>
                  <th className="px-4 py-3 font-medium">Manifest</th>
                </tr>
              </thead>
              <tbody>
                {project.dependencies.slice(0, 30).map((dep, i) => (
                  <tr
                    key={`${dep.name}-${dep.sourceFile}-${i}`}
                    className="border-t border-[var(--border-default)] transition hover:bg-[var(--bg-subtle)]/60"
                  >
                    <td className="px-4 py-3 font-mono font-medium text-[var(--text-primary)]">
                      {dep.name}
                    </td>
                    <td className="px-4 py-3 font-mono text-[var(--text-secondary)]">{dep.version}</td>
                    <td className="px-4 py-3">
                      <span className="rl-chip uppercase tracking-wide">
                        {dep.scope}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-[var(--text-secondary)]">{dep.ecosystem}</td>
                    <td className="px-4 py-3">
                      <button
                        type="button"
                        onClick={() => onOpenFile(dep.sourceFile)}
                        className={`rounded-full font-mono text-[var(--accent)] hover:underline ${focusRing}`}
                      >
                        {dep.sourceFile}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Excluded files transparency */}
      <section className="rl-panel overflow-hidden">
        <button
          type="button"
          aria-expanded={showExcluded}
          onClick={() => setShowExcluded((v) => !v)}
          className={`flex w-full items-center justify-between gap-3 rounded-full text-left text-sm font-medium text-[var(--text-secondary)] transition hover:text-[var(--text-primary)] ${focusRing}`}
        >
          <span className="flex items-center gap-2.5">
            {showExcluded ? (
              <ChevronDown className="h-4 w-4 shrink-0" aria-hidden="true" />
            ) : (
              <ChevronRight className="h-4 w-4 shrink-0" aria-hidden="true" />
            )}
            Excluded Files &amp; Analysis Transparency ({project.excludedCount})
          </span>
          <span className="rl-chip shrink-0">
            {showExcluded ? "Hide" : "Inspect exclusions"}
          </span>
        </button>
        {showExcluded && (
          <div className="pt-5">
            {project.excludedFiles.length === 0 ? (
              <p className="text-xs text-[var(--text-muted)]">
                No files were excluded during this analysis run.
              </p>
            ) : (
              <ul className="max-h-64 space-y-1 overflow-y-auto rounded-2xl bg-[var(--bg-canvas)] p-4 font-mono text-[11px]">
                {project.excludedFiles.map((ex, i) => (
                  <li key={`${ex.path}-${i}`} className="flex items-center justify-between gap-4 py-1">
                    <span className="truncate text-[var(--text-primary)]">{ex.path}</span>
                    <span className="shrink-0 text-[var(--text-muted)]">{ex.reason}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
