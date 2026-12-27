"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowDown,
  ArrowRight,
  ArrowUpRight,
  Clock,
  Code2,
  FolderGit2,
  GitBranch,
  Layers3,
  Loader2,
  MessageSquareCode,
  Moon,
  Network,
  Route,
  SearchCode,
  ShieldCheck,
  Sparkles,
  Sun,
  Trash2,
} from "lucide-react";
import { BrandLogo } from "./BrandLogo";
import { ErrorBanner } from "./ErrorBanner";
import { ImmersiveHero } from "./ImmersiveHero";
import { ImportSection } from "./ImportSection";
import { LandingGraphPreview } from "./LandingGraphPreview";
import { useTheme } from "./ThemeProvider";
import { formatRelativeDate } from "@/lib/utils";
import type { ErrorDetail } from "@/lib/types";

export interface ProjectSummaryCard {
  id: string;
  name: string;
  sourceType: string;
  owner: string | null;
  defaultBranch: string;
  primaryLanguage: string | null;
  totalFiles: number;
  analysisStatus: string;
  lastAnalyzedAt: string | null;
}

interface LandingClientProps {
  initialProjects: ProjectSummaryCard[];
  demoProjectId: string | null;
  aiConfigured: boolean;
}

const CAPABILITIES = [
  {
    number: "01",
    icon: Network,
    title: "Architecture intelligence",
    description: "See how modules, routes, services and data models connect. Every relationship is grounded in extracted repository evidence.",
    tag: "STRUCTURE",
  },
  {
    number: "02",
    icon: Route,
    title: "Function-level flows",
    description: "Follow meaningful journeys across files, from an entry point through calls and APIs to the code that does the work.",
    tag: "TRACEABILITY",
  },
  {
    number: "03",
    icon: SearchCode,
    title: "Codebase search",
    description: "Find files, symbols, routes, imports and code lines with deterministic search built for real engineering questions.",
    tag: "DISCOVERY",
  },
  {
    number: "04",
    icon: MessageSquareCode,
    title: "Evidence-led AI",
    description: "Ask questions in repository context and inspect the source references behind each answer. No evidence, no invented answer.",
    tag: "UNDERSTANDING",
  },
];

export function LandingClient({
  initialProjects,
  demoProjectId,
  aiConfigured,
}: LandingClientProps) {
  const router = useRouter();
  const { theme, toggleTheme } = useTheme();
  const [projects, setProjects] = useState(initialProjects);
  const [loadingDemo, setLoadingDemo] = useState(false);
  const [demoError, setDemoError] = useState<ErrorDetail | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  async function handleExploreDemo() {
    if (loadingDemo) return;
    setLoadingDemo(true);
    setDemoError(null);
    try {
      const res = await fetch("/api/projects/demo", { method: "POST" });
      const data = (await res.json()) as { projectId?: string; error?: ErrorDetail };
      if (!res.ok || !data.projectId) {
        setDemoError(data.error ?? {
          code: "DEMO_ERROR",
          message: "Could not initialize the demo repository.",
          recoveryAction: "Try again or import a repository via ZIP.",
          retryable: true,
        });
        return;
      }
      router.push(`/projects/${data.projectId}`);
    } catch {
      setDemoError({
        code: "NETWORK_ERROR",
        message: "Failed to contact the server while preparing the demo project.",
        recoveryAction: "Ensure the RepoLens server is running and retry.",
        retryable: true,
      });
    } finally {
      setLoadingDemo(false);
    }
  }

  async function handleDeleteProject(id: string) {
    setDeletingId(id);
    try {
      const res = await fetch(`/api/projects/${id}`, { method: "DELETE" });
      if (res.ok) setProjects((prev) => prev.filter((project) => project.id !== id));
    } finally {
      setDeletingId(null);
    }
  }

  function scrollToImport() {
    document.getElementById("import-section")?.scrollIntoView({ behavior: "smooth" });
  }

  return (
    <div className="landing-shell min-h-screen overflow-hidden bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      <header className="landing-header sticky top-0 z-40 border-b border-white/10">
        <div className="mx-auto flex h-[76px] max-w-[1440px] items-center justify-between px-5 sm:px-8 lg:px-12">
          <Link href="/" className="group flex items-center gap-3" aria-label="RepoLens home">
            <BrandLogo className="h-8 w-8 transition-transform duration-500 group-hover:rotate-[-8deg] group-hover:scale-105" />
            <span className="text-[15px] font-semibold tracking-[-0.04em] text-white">RepoLens<span className="text-blue-400">.</span></span>
          </Link>

          <nav className="hidden items-center gap-9 text-[12px] font-medium tracking-wide text-white/55 md:flex" aria-label="Main navigation">
            <a href="#capabilities" className="transition-colors hover:text-white">Capabilities</a>
            <a href="#how-it-works" className="transition-colors hover:text-white">How it works</a>
            <a href="#import-section" className="transition-colors hover:text-white">Get started</a>
          </nav>

          <div className="flex items-center gap-3">
            <span className={`hidden items-center gap-2 rounded-full border px-3 py-1.5 text-[10px] font-medium tracking-wide sm:inline-flex ${aiConfigured ? "border-emerald-400/20 bg-emerald-400/[0.07] text-emerald-300" : "border-white/10 bg-white/[0.04] text-white/45"}`}>
              <span className={`h-1.5 w-1.5 rounded-full ${aiConfigured ? "bg-emerald-400" : "bg-amber-400"}`} />
              {aiConfigured ? "AI CONNECTED" : "STATIC INTELLIGENCE"}
            </span>
            <button type="button" onClick={toggleTheme} aria-label="Toggle color theme" className="rounded-full border border-white/10 bg-white/[0.04] p-2 text-white/65 transition hover:border-white/25 hover:text-white">
              {theme === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
            <button type="button" onClick={scrollToImport} className="hidden rounded-full bg-white px-4 py-2.5 text-[11px] font-semibold text-[#080b12] transition hover:bg-blue-100 sm:inline-flex">
              Open workspace <ArrowUpRight className="ml-1 h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </header>

      <main>
        <section className="landing-hero relative isolate flex min-h-[760px] items-center">
          <div className="landing-grid pointer-events-none absolute inset-0" />
          <div className="landing-hero-glow pointer-events-none absolute inset-0" />
          <div className="absolute inset-0 overflow-hidden">
            <ImmersiveHero />
          </div>
          <div className="relative z-10 mx-auto grid w-full max-w-[1440px] items-center gap-5 px-5 pb-24 pt-20 sm:px-8 lg:grid-cols-[0.9fr_1.1fr] lg:px-12 lg:pb-32 lg:pt-28">
            <div className="max-w-[690px]">
              <div className="landing-eyebrow mb-8 inline-flex items-center gap-2">
                <Sparkles className="h-3.5 w-3.5 text-cyan-300" />
                <span>CODEBASE INTELLIGENCE, REIMAGINED</span>
              </div>
              <h1 className="landing-headline text-[clamp(3.8rem,8vw,7.6rem)] font-semibold leading-[0.88] tracking-[-0.085em] text-white">
                SEE BEYOND<br />
                <span className="landing-headline-accent">THE CODE.</span>
              </h1>
              <p className="mt-8 max-w-[490px] text-[15px] leading-7 text-slate-300/75 sm:text-[17px] sm:leading-8">
                Turn complex repositories into systems you can see, understand and explore. Architecture, code flows and answers — connected to the evidence.
              </p>
              <div className="mt-10 flex flex-col gap-3 sm:flex-row">
                <button type="button" onClick={scrollToImport} className="landing-primary-button inline-flex items-center justify-center gap-3 rounded-full px-7 py-4 text-[12px] font-semibold">
                  Explore RepoLens <ArrowUpRight className="h-4 w-4" />
                </button>
                <button type="button" onClick={handleExploreDemo} disabled={loadingDemo} className="landing-secondary-button inline-flex items-center justify-center gap-3 rounded-full px-7 py-4 text-[12px] font-semibold disabled:opacity-60">
                  {loadingDemo ? <Loader2 className="h-4 w-4 animate-spin" /> : <Code2 className="h-4 w-4" />}
                  {loadingDemo ? "Preparing demo…" : "Explore live demo"}
                </button>
              </div>
              {demoError && <ErrorBanner error={demoError} onRetry={handleExploreDemo} className="mt-5 max-w-xl text-left" />}
              <div className="mt-16 flex flex-wrap items-center gap-x-8 gap-y-4 border-t border-white/10 pt-6 text-[10px] uppercase tracking-[0.18em] text-white/40">
                <span>Static analysis first</span>
                <span>Evidence-backed answers</span>
                <span>Zero imported code execution</span>
              </div>
            </div>
            <div className="relative hidden min-h-[560px] lg:block">
              <div className="hero-scene-caption absolute right-4 top-12 z-10">
                <span className="block text-[9px] tracking-[0.22em] text-cyan-200/70">REPOSITORY / 3D TOPOLOGY</span>
                <span className="mt-2 block font-mono text-[10px] text-white/35">FILES · SYMBOLS · DEPENDENCIES</span>
              </div>
              <div className="hero-scene-coordinate absolute bottom-10 right-0 z-10 font-mono text-[9px] leading-5 text-white/30">
                <span className="block">SYSTEM MAP / 001</span>
                <span className="block">STRUCTURE DETECTED</span>
                <span className="block text-cyan-200/65">EVIDENCE LINKED</span>
              </div>
              <div className="hero-scene-crosshair absolute left-[22%] top-[25%] z-10 h-8 w-8 rounded-full border border-cyan-200/20" />
            </div>
          </div>
          <a href="#manifesto" className="absolute bottom-8 left-1/2 z-20 flex -translate-x-1/2 flex-col items-center gap-2 text-[9px] uppercase tracking-[0.22em] text-white/35 transition hover:text-white/70">
            Scroll to explore <ArrowDown className="h-3.5 w-3.5 animate-bounce" />
          </a>
        </section>

        <section id="manifesto" className="landing-manifesto relative border-y border-white/[0.07] px-5 py-28 sm:px-8 lg:px-12 lg:py-40">
          <div className="mx-auto grid max-w-[1240px] gap-12 lg:grid-cols-[0.6fr_1.4fr]">
            <div className="landing-section-label">01 / THE IDEA</div>
            <div>
              <p className="max-w-5xl text-[clamp(2.2rem,5vw,5rem)] font-medium leading-[1.06] tracking-[-0.065em] text-white">
                A codebase is more than files. It is a living system of <span className="text-blue-400">relationships</span>, decisions and flows.
              </p>
              <p className="mt-8 max-w-2xl text-sm leading-7 text-white/45">
                RepoLens makes that hidden structure navigable — starting with deterministic analysis, then connecting every insight to the repository evidence behind it.
              </p>
            </div>
          </div>
        </section>

        <section id="how-it-works" className="landing-section-wrap px-5 py-24 sm:px-8 lg:px-12 lg:py-32">
          <div className="mx-auto max-w-[1240px]">
            <div className="mb-14 flex flex-col justify-between gap-6 md:flex-row md:items-end">
              <div>
                <div className="landing-section-label mb-5">02 / FROM REPOSITORY TO UNDERSTANDING</div>
                <h2 className="max-w-3xl text-[clamp(2.5rem,5vw,4.7rem)] font-semibold leading-[0.95] tracking-[-0.07em] text-white">Make the invisible<br />structure visible.</h2>
              </div>
              <p className="max-w-sm text-sm leading-7 text-white/45">A careful pipeline turns source code into a navigable map — without executing the code you import or inventing relationships.</p>
            </div>
            <div className="grid gap-3 md:grid-cols-3">
              {[
                { step: "01", title: "Bring your code", text: "Import a public GitHub repository or upload a ZIP. RepoLens validates and safely extracts the source." },
                { step: "02", title: "Reveal the structure", text: "Parsers identify symbols, imports, routes, data models and relationships from the actual files." },
                { step: "03", title: "Explore with evidence", text: "Navigate architecture, trace flows, inspect impact and ask questions backed by source citations." },
              ].map((item) => (
                <article key={item.step} className="landing-step-card group">
                  <span className="font-mono text-[11px] tracking-[0.18em] text-cyan-300/75">/{item.step}</span>
                  <h3 className="mt-12 text-xl font-semibold tracking-[-0.04em] text-white">{item.title}</h3>
                  <p className="mt-3 text-[13px] leading-6 text-white/45">{item.text}</p>
                  <div className="landing-step-line mt-9" />
                </article>
              ))}
            </div>
          </div>
        </section>

        <section id="capabilities" className="landing-capabilities px-5 py-24 sm:px-8 lg:px-12 lg:py-32">
          <div className="mx-auto max-w-[1240px]">
            <div className="landing-section-label mb-5">03 / THE TOOLSET</div>
            <div className="mb-14 flex flex-col justify-between gap-6 md:flex-row md:items-end">
              <h2 className="max-w-3xl text-[clamp(2.6rem,5vw,4.8rem)] font-semibold leading-[0.94] tracking-[-0.07em] text-white">Clarity at every<br />level of the stack.</h2>
              <p className="max-w-sm text-sm leading-7 text-white/45">From system-wide architecture to a single source line, move through your codebase with context.</p>
            </div>
            <div className="grid gap-px overflow-hidden rounded-2xl border border-white/10 bg-white/10 sm:grid-cols-2">
              {CAPABILITIES.map((feature) => {
                const Icon = feature.icon;
                return (
                  <article key={feature.number} className="landing-capability-card group">
                    <div className="flex items-start justify-between">
                      <span className="font-mono text-[10px] tracking-[0.18em] text-white/30">{feature.number} / {feature.tag}</span>
                      <Icon className="h-5 w-5 text-blue-300/75 transition-transform duration-500 group-hover:-translate-y-1 group-hover:translate-x-1" />
                    </div>
                    <h3 className="mt-16 text-2xl font-semibold tracking-[-0.05em] text-white">{feature.title}</h3>
                    <p className="mt-3 max-w-md text-[13px] leading-6 text-white/45">{feature.description}</p>
                    <div className="mt-8 flex items-center gap-2 text-[10px] uppercase tracking-[0.16em] text-cyan-200/65">Explore capability <ArrowUpRight className="h-3 w-3" /></div>
                  </article>
                );
              })}
            </div>
          </div>
        </section>

        <section className="landing-graph-section px-5 py-24 sm:px-8 lg:px-12 lg:py-32">
          <div className="mx-auto max-w-[1240px]">
            <div className="grid items-end gap-8 lg:grid-cols-[0.8fr_1.2fr]">
              <div>
                <div className="landing-section-label mb-5">04 / A SYSTEM YOU CAN SEE</div>
                <h2 className="text-[clamp(2.5rem,5vw,4.6rem)] font-semibold leading-[0.95] tracking-[-0.07em] text-white">Not a diagram.<br /><span className="text-blue-400">Your architecture.</span></h2>
                <p className="mt-6 max-w-md text-sm leading-7 text-white/45">Explore the relationships extracted from a real repository. Select nodes, follow dependencies and move directly into the source.</p>
              </div>
              <div className="landing-graph-frame min-h-[420px] overflow-hidden rounded-2xl">
                <LandingGraphPreview demoProjectId={demoProjectId} />
              </div>
            </div>
          </div>
        </section>

        <section id="import-section" className="landing-import-section px-5 py-24 sm:px-8 lg:px-12 lg:py-32">
          <div className="mx-auto max-w-[1120px]">
            <div className="mb-10 text-center">
              <div className="landing-section-label mb-5">05 / START EXPLORING</div>
              <h2 className="text-[clamp(2.6rem,5vw,4.8rem)] font-semibold leading-[0.95] tracking-[-0.07em] text-white">Bring a codebase<br />into focus.</h2>
              <p className="mx-auto mt-6 max-w-xl text-sm leading-7 text-white/45">Start with a public GitHub repository or upload a ZIP archive. Your code is analysed, not executed.</p>
            </div>
            <div className="landing-import-panel">
              <ImportSection />
            </div>
          </div>
        </section>

        {projects.length > 0 && (
          <section className="px-5 pb-28 sm:px-8 lg:px-12">
            <div className="mx-auto max-w-[1240px]">
              <div className="mb-8 flex items-end justify-between gap-4">
                <div>
                  <div className="landing-section-label mb-3">YOUR WORKSPACE</div>
                  <h2 className="text-3xl font-semibold tracking-[-0.06em] text-white">Recently explored</h2>
                </div>
                <span className="text-[10px] uppercase tracking-[0.16em] text-white/30">Persisted projects</span>
              </div>
              <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
                {projects.map((project) => (
                  <article key={project.id} className="landing-project-card">
                    <div className="flex items-start justify-between gap-3">
                      <Link href={`/projects/${project.id}`} className="flex min-w-0 items-center gap-2 text-sm font-semibold text-white transition hover:text-cyan-200">
                        <FolderGit2 className="h-4 w-4 shrink-0 text-blue-300" />
                        <span className="truncate">{project.name}</span>
                      </Link>
                      <span className="rounded-full border border-white/10 px-2 py-1 text-[9px] uppercase tracking-wider text-white/40">{project.sourceType}</span>
                    </div>
                    <div className="mt-5 flex flex-wrap gap-x-4 gap-y-2 text-[11px] text-white/40">
                      <span>{project.primaryLanguage ?? "Mixed"}</span>
                      <span className="inline-flex items-center gap-1"><GitBranch className="h-3 w-3" />{project.defaultBranch}</span>
                      <span>{project.totalFiles} files</span>
                    </div>
                    <div className="mt-5 flex items-center justify-between border-t border-white/10 pt-4">
                      <span className="inline-flex items-center gap-1.5 text-[10px] text-white/35"><Clock className="h-3 w-3" />{formatRelativeDate(project.lastAnalyzedAt)}</span>
                      <div className="flex items-center gap-3">
                        <button type="button" onClick={() => handleDeleteProject(project.id)} disabled={deletingId === project.id} aria-label={`Delete ${project.name}`} className="text-white/30 transition hover:text-red-300 disabled:opacity-50">
                          {deletingId === project.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}
                        </button>
                        <Link href={`/projects/${project.id}`} className="inline-flex items-center gap-1 text-[11px] font-semibold text-cyan-200/80 hover:text-white">Open <ArrowRight className="h-3 w-3" /></Link>
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            </div>
          </section>
        )}

        <section id="security" className="border-t border-white/[0.08] bg-[#080b11] px-5 py-16 sm:px-8 lg:px-12">
          <div className="mx-auto flex max-w-[1240px] flex-col gap-6 md:flex-row md:items-start">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-emerald-300/20 bg-emerald-300/[0.07] text-emerald-300"><ShieldCheck className="h-5 w-5" /></div>
            <div>
              <div className="landing-section-label mb-3">BUILT WITH CARE</div>
              <h2 className="text-xl font-semibold tracking-[-0.04em] text-white">Your code stays yours.</h2>
              <p className="mt-3 max-w-3xl text-[12px] leading-6 text-white/40">
                RepoLens performs static analysis only — it never executes imported source code or package install scripts. GitHub URLs are validated, ZIP extraction is protected against path traversal and archive abuse, and secret values are redacted before storage or display. Project data and repository-grounded answers remain isolated by project.
              </p>
            </div>
          </div>
        </section>
      </main>

      <footer className="landing-footer border-t border-white/[0.08] px-5 py-8 sm:px-8 lg:px-12">
        <div className="mx-auto flex max-w-[1240px] flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <Link href="/" className="flex items-center gap-2.5 text-sm font-semibold tracking-[-0.04em] text-white"><BrandLogo className="h-6 w-6" />RepoLens<span className="text-blue-400">.</span></Link>
          <span className="text-[10px] uppercase tracking-[0.16em] text-white/30">Understand the system. Not just the syntax.</span>
          <a href="#top" className="inline-flex items-center gap-1 text-[10px] text-white/45 hover:text-white">Back to top <ArrowUpRight className="h-3 w-3" /></a>
        </div>
      </footer>
    </div>
  );
}
