"use client";

import { useState } from "react";
import { AlertTriangle, Check, Copy, Lock, ShieldAlert, Terminal } from "lucide-react";
import type { DashboardProject } from "./types";

const focusRing =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--accent)]";

export function SetupGuideView({
  project,
  onOpenFile,
}: {
  project: DashboardProject;
  onOpenFile: (path: string) => void;
}) {
  const [copiedCmd, setCopiedCmd] = useState<string | null>(null);
  const guide = project.setupGuide;

  function copyCmd(cmd: string) {
    navigator.clipboard.writeText(cmd).then(() => {
      setCopiedCmd(cmd);
      setTimeout(() => setCopiedCmd(null), 1500);
    });
  }

  if (!guide) {
    return (
      <div className="rl-view mx-auto w-full max-w-5xl px-4 py-8 sm:px-6 sm:py-10">
        <div className="rl-panel rounded-3xl bg-[var(--bg-surface)] text-sm leading-6 text-[var(--text-muted)]">
          No setup guide metadata was generated for this project.
        </div>
      </div>
    );
  }

  return (
    <div className="rl-view mx-auto w-full max-w-5xl space-y-8 px-4 py-8 sm:px-6 sm:py-10">
      <header className="px-1 pt-2 sm:px-2">
        <p className="rl-eyebrow text-[11px] font-semibold uppercase tracking-[0.18em] text-[var(--text-muted)]">Run it locally</p>
        <h1 className="rl-display mt-3 text-4xl font-semibold tracking-tight text-[var(--text-primary)] sm:text-5xl">Project Setup Guide</h1>
        <p className="mt-4 max-w-3xl text-sm leading-6 text-[var(--text-secondary)]">
          Extracted statically from manifests, Docker files, README, and environment templates. RepoLens never executes imported scripts or exposes secret values.
        </p>
      </header>

      {/* Warnings */}
      {guide.missingOrWarnings.length > 0 && (
        <div className="space-y-3 rounded-3xl bg-amber-500/10 p-5 sm:p-6">
          {guide.missingOrWarnings.map((w, i) => (
            <div key={i} className="flex items-start gap-2.5 text-[13px] leading-6 text-amber-800 dark:text-amber-300">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{w}</span>
            </div>
          ))}
        </div>
      )}

      {/* Summary Cards: Runtimes / Package Managers / Services */}
      <div className="grid grid-cols-1 items-start gap-4 md:grid-cols-3">
        <div className="rl-panel rounded-3xl bg-[var(--bg-surface)]">
          <h2 className="rl-eyebrow text-[11px] font-semibold uppercase tracking-[0.18em] text-[var(--text-muted)] mb-4">
            Required Runtimes
          </h2>
          {guide.runtimes.length === 0 ? (
            <p className="text-sm leading-6 text-[var(--text-muted)]">Manual verification needed</p>
          ) : (
            <ul className="space-y-2.5">
              {guide.runtimes.map((r, i) => (
                <li key={i} className="flex flex-col rounded-2xl bg-[var(--bg-subtle)] px-4 py-3">
                  <span className="text-sm font-semibold text-[var(--text-primary)]">{r.name}</span>
                  <span className="mt-0.5 break-all font-mono text-[11px] leading-5 text-[var(--text-muted)]">
                    {r.version ?? "unspecified"} ({r.sourceFile})
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="rl-panel rounded-3xl bg-[var(--bg-surface)]">
          <h2 className="rl-eyebrow text-[11px] font-semibold uppercase tracking-[0.18em] text-[var(--text-muted)] mb-4">
            Package Managers
          </h2>
          {guide.packageManagers.length === 0 ? (
            <p className="text-sm leading-6 text-[var(--text-muted)]">None detected</p>
          ) : (
            <ul className="space-y-2.5">
              {guide.packageManagers.map((pm, i) => (
                <li key={i} className="rounded-2xl bg-[var(--bg-subtle)] px-4 py-3">
                  <span className="text-sm font-semibold text-[var(--text-primary)]">{pm.name}</span>{" "}
                  {pm.version && <span className="font-mono text-[var(--text-muted)]">{pm.version}</span>}
                  <span className="mt-0.5 block break-all font-mono text-[11px] leading-5 text-[var(--text-muted)]">{pm.sourceFile}</span>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="rl-panel rounded-3xl bg-[var(--bg-surface)]">
          <h2 className="rl-eyebrow text-[11px] font-semibold uppercase tracking-[0.18em] text-[var(--text-muted)] mb-4">
            Detected Services
          </h2>
          {guide.externalServices.length === 0 ? (
            <p className="text-sm leading-6 text-[var(--text-muted)]">No external backing services detected</p>
          ) : (
            <ul className="space-y-2.5">
              {guide.externalServices.slice(0, 8).map((s, i) => (
                <li key={i} className="rounded-2xl bg-[var(--bg-subtle)] px-4 py-3">
                  <span className="text-sm font-semibold text-[var(--text-primary)]">{s.name}</span>
                  <span className="mt-0.5 block break-all font-mono text-[11px] leading-5 text-[var(--text-muted)]">{s.sourceFile}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {/* Step-by-Step Instructions */}
      <section className="space-y-4">
        <div className="px-1 sm:px-2">
          <p className="rl-eyebrow text-[11px] font-semibold uppercase tracking-[0.18em] text-[var(--text-muted)]">Sequence</p>
          <h2 className="rl-section-title mt-2">Step-by-Step Setup</h2>
        </div>
        {guide.steps.map((step) => (
          <div
            key={step.order}
            className="rl-panel rounded-3xl bg-[var(--bg-surface)]"
          >
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--text-primary)] font-mono text-xs font-semibold text-[var(--bg-canvas)]">
                  {step.order}
                </span>
                <h3 className="text-base font-semibold tracking-tight text-[var(--text-primary)]">{step.title}</h3>
              </div>
              {step.needsManualVerification && (
                <span className="inline-flex items-center rounded-full bg-amber-500/15 px-3 py-1 text-[11px] font-semibold text-amber-700 dark:text-amber-300">
                  Verify manually
                </span>
              )}
            </div>
            <p className="mt-3 text-sm leading-6 text-[var(--text-secondary)] sm:pl-11">
              {step.description}
            </p>
            {step.commands.length > 0 && (
              <div className="mt-4 space-y-2 sm:pl-11">
                {step.commands.map((cmd) => (
                  <div
                    key={cmd}
                    className="flex items-center justify-between gap-3 rounded-2xl bg-[var(--bg-subtle)] px-4 py-3 font-mono text-xs"
                  >
                    <span className="flex min-w-0 items-center gap-2.5 overflow-x-auto">
                      <Terminal className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
                      <code>{cmd}</code>
                    </span>
                    <button
                      type="button"
                      onClick={() => copyCmd(cmd)}
                      className="rl-chip shrink-0 justify-center"
                      aria-label={`Copy command ${cmd}`}
                    >
                      {copiedCmd === cmd ? (
                        <Check className="h-3.5 w-3.5 text-emerald-500" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                    </button>
                  </div>
                ))}
              </div>
            )}
            {step.sourceFiles.length > 0 && (
              <div className="mt-4 flex flex-wrap items-center gap-2 sm:pl-11">
                <span className="rl-eyebrow text-[11px] font-semibold uppercase tracking-[0.18em] text-[var(--text-muted)]">Evidence</span>
                {step.sourceFiles.map((f) => (
                  <button
                    key={f}
                    type="button"
                    onClick={() => onOpenFile(f)}
                    className="rl-citation text-left font-medium"
                  >
                    {f}
                  </button>
                ))}
              </div>
            )}
          </div>
        ))}
      </section>

      {/* Environment Variable NAMES Only */}
      {guide.envVars.length > 0 && (
        <section className="rl-panel rounded-3xl bg-[var(--bg-surface)]">
          <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
            <h2 className="flex items-center gap-2.5 text-lg font-semibold tracking-tight text-[var(--text-primary)]">
              <Lock className="h-5 w-5 text-emerald-500" />
              Environment Variables ({guide.envVars.length})
            </h2>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--bg-subtle)] px-3 py-1.5 text-[11px] font-medium text-[var(--text-secondary)]">
              <ShieldAlert className="h-3.5 w-3.5" />
              Names only — secret values are never exposed
            </span>
          </div>
          <div className="overflow-x-auto rounded-3xl bg-[var(--bg-canvas)] p-2">
            <table className="w-full text-left text-xs">
              <thead className="text-[var(--text-muted)]">
                <tr>
                  <th className="px-4 py-3 text-[11px] font-semibold uppercase tracking-[0.14em]">Variable Name</th>
                  <th className="px-4 py-3 text-[11px] font-semibold uppercase tracking-[0.14em]">Source File</th>
                  <th className="px-4 py-3 text-[11px] font-semibold uppercase tracking-[0.14em]">Status</th>
                </tr>
              </thead>
              <tbody>
                {guide.envVars.map((env) => (
                  <tr key={env.name} className="transition-colors hover:bg-[var(--bg-surface)]">
                    <td className="px-4 py-3 font-mono font-medium text-[var(--text-primary)]">
                      {env.name}
                    </td>
                    <td className="px-4 py-3">
                      <button
                        type="button"
                        onClick={() => onOpenFile(env.sourceFile)}
                        className={`-ml-2 rounded-full px-2 py-1 font-mono text-[11px] font-medium text-[var(--accent)] transition-colors hover:bg-[var(--bg-subtle)] hover:underline ${focusRing}`}
                      >
                        {env.sourceFile}
                      </button>
                    </td>
                    <td className="px-4 py-3">
                      {env.isRedacted ? (
                        <span className="inline-flex items-center rounded-full bg-amber-500/15 px-2.5 py-1 text-[11px] font-semibold text-amber-700 dark:text-amber-300">
                          Value redacted
                        </span>
                      ) : env.hasPlaceholderValue ? (
                        <span className="inline-flex items-center rounded-full bg-emerald-500/15 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                          In template
                        </span>
                      ) : (
                        <span className="inline-flex items-center rounded-full bg-[var(--bg-subtle)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-secondary)]">
                          Referenced in code
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Scripts */}
      {guide.scripts.length > 0 && (
        <section className="rl-panel rounded-3xl bg-[var(--bg-surface)]">
          <h2 className="mb-5 text-lg font-semibold tracking-tight text-[var(--text-primary)]">Detected Scripts ({guide.scripts.length})</h2>
          <div className="overflow-x-auto rounded-3xl bg-[var(--bg-canvas)] p-2">
            <table className="w-full text-left text-xs">
              <thead className="text-[var(--text-muted)]">
                <tr>
                  <th className="px-4 py-3 text-[11px] font-semibold uppercase tracking-[0.14em]">Script</th>
                  <th className="px-4 py-3 text-[11px] font-semibold uppercase tracking-[0.14em]">Command</th>
                  <th className="px-4 py-3 text-[11px] font-semibold uppercase tracking-[0.14em]">File</th>
                </tr>
              </thead>
              <tbody>
                {guide.scripts.map((sc, i) => (
                  <tr key={`${sc.sourceFile}-${sc.name}-${i}`} className="transition-colors hover:bg-[var(--bg-surface)]">
                    <td className="px-4 py-3 font-mono font-medium text-[var(--text-primary)]">{sc.name}</td>
                    <td className="px-4 py-3 font-mono text-[11px] leading-5 text-[var(--text-secondary)]">{sc.command}</td>
                    <td className="px-4 py-3 font-mono text-[11px] text-[var(--text-muted)]">{sc.sourceFile}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
