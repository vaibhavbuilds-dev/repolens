"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { BrandLogo } from "@/components/BrandLogo";
import { HeroStage } from "@/components/landing/HeroStage";
import { MagneticLink, ScrollFillText } from "@/components/landing/motion";
import "./landing.css";

/**
 * Dark-first cinematic landing. One continuous graphite environment:
 * hero 3D architecture stage -> problem -> transformation -> architecture
 * -> code flow -> Ask evidence -> impact -> trust -> final CTA.
 * Demo visuals are labelled; every claim matches shipped functionality.
 */

const FLOW = [
  { label: "page.tsx", kind: "ENTRY", note: "User clicks Import" },
  { label: "api/import", kind: "CONTROLLER", note: "URL validated, size bounded" },
  { label: "analyzer.ts", kind: "SERVICE", note: "Files parsed, symbols extracted" },
  { label: "resolver.ts", kind: "MODULE", note: "Imports mapped to files" },
  { label: "postgres", kind: "DATABASE", note: "Project saved, owner-scoped" },
];

const IMPACT = [
  { file: "src/lib/ingestion/githubFetcher.ts", hits: "import route · analysis pipeline · 8 tests", level: "Direct" },
  { file: "src/lib/analysis/dependencyResolver.ts", hits: "architecture graph · code flows · impact view", level: "Direct" },
  { file: "src/auth.ts", hits: "every project page · all project APIs", level: "Verified" },
];

export function LandingPage({ signedIn }: { signedIn: boolean }) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [flowStep, setFlowStep] = useState(0);

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const items = root.querySelectorAll(".landing-reveal");
    const observer = new IntersectionObserver(
      (entries) => entries.forEach((e) => {
        if (e.isIntersecting) { e.target.classList.add("landing-reveal-visible"); observer.unobserve(e.target); }
      }),
      { threshold: 0.12 },
    );
    items.forEach((i) => observer.observe(i));
    return () => observer.disconnect();
  }, []);

  // Code-flow demo: a request travelling the architecture, step by step.
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) { setFlowStep(FLOW.length - 1); return; }
    const id = window.setInterval(() => setFlowStep((s) => (s + 1) % FLOW.length), 1600);
    return () => window.clearInterval(id);
  }, []);

  const ctaHref = signedIn ? "/dashboard" : "/demo";
  const navHref = signedIn ? "/dashboard" : "/login";
  const ctaLabel = signedIn ? "Open dashboard" : "Explore RepoLens";

  return (
    <div ref={rootRef} className="rl-immersive min-h-screen antialiased">
      {/* Elegant integrated nav — gradient + blur, no floating grey pill */}
      <header className="rl-nav fixed inset-x-0 top-0 z-40">
        <div className="mx-auto flex max-w-[1400px] items-center justify-between px-5 py-4 sm:px-10">
          <Link href="/" className="flex items-center gap-2.5 text-lg font-semibold tracking-tight text-white">
            <BrandLogo className="h-7 w-7 shrink-0" /> RepoLens
          </Link>
          <nav className="flex items-center gap-2 text-sm" aria-label="Primary">
            <a href="#architecture" className="hidden px-3 py-2 text-neutral-300 transition hover:text-white md:block">Architecture</a>
            <a href="#flows" className="hidden px-3 py-2 text-neutral-300 transition hover:text-white md:block">Code flows</a>
            <a href="#ask" className="hidden px-3 py-2 text-neutral-300 transition hover:text-white md:block">Ask</a>
            <a href="#trust" className="hidden px-3 py-2 text-neutral-300 transition hover:text-white md:block">Security</a>
            <a href="https://github.com/vaibhavbuilds-dev/repolens" target="_blank" rel="noreferrer"
              className="hidden rounded-full border border-white/20 px-5 py-2.5 text-xs font-semibold uppercase tracking-widest text-white transition hover:border-white/50 sm:block">
              GitHub
            </a>
            <Link href={navHref}
              className="rounded-full bg-blue-600 px-5 py-2.5 text-xs font-semibold uppercase tracking-widest text-white transition hover:bg-blue-500">
              {signedIn ? "Dashboard" : "Sign in"}
            </Link>
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-[1400px] px-5 sm:px-10">
        {/* Hero */}
        <section className="pt-36 sm:pt-44">
          <p className="landing-reveal text-xs font-semibold uppercase tracking-[0.3em] text-blue-300">
            Engineering intelligence for unfamiliar codebases
          </p>
          <h1 className="mt-8 max-w-5xl text-5xl font-semibold leading-[1.02] tracking-tight text-white sm:text-7xl lg:text-8xl">
            <span className="block overflow-hidden pb-1"><span className="landing-line block">Understand any codebase.</span></span>
            <span className="block overflow-hidden pb-2">
              <span className="landing-line block text-neutral-400" style={{ animationDelay: "0.14s" }}>Without getting lost.</span>
            </span>
          </h1>
          <p className="landing-reveal mt-8 max-w-2xl text-base leading-relaxed text-neutral-300 sm:text-lg">
            Turn unfamiliar repositories into interactive architecture maps, understandable
            documentation, and searchable engineering knowledge.
          </p>
          <div className="landing-reveal mt-10 flex flex-wrap items-center gap-4">
            <MagneticLink href={ctaHref} className="inline-block rounded-full bg-blue-600 px-8 py-4 text-sm font-semibold text-white hover:bg-blue-500">
              {ctaLabel} →
            </MagneticLink>
            <MagneticLink href="/demo" className="inline-block rounded-full border border-white/25 px-8 py-4 text-sm font-semibold text-white hover:border-white/60">
              Explore demo — no login
            </MagneticLink>
          </div>
        </section>

        {/* 3D architecture environment */}
        <section id="architecture" className="landing-reveal mt-16 scroll-mt-28">
          <div className="rl-stage-frame overflow-hidden rounded-[28px] px-4 py-10 sm:px-10">
            <HeroStage />
          </div>
          <p className="mt-5 text-center text-xs uppercase tracking-[0.3em] text-neutral-500">Scroll — the system becomes a map</p>
        </section>

        {/* Problem -> transformation */}
        <section className="py-32 sm:py-40">
          <h2 className="landing-reveal max-w-4xl text-4xl font-semibold leading-tight tracking-tight text-white sm:text-6xl">
            Writing code is easy now. <span className="text-neutral-400">Understanding someone else&apos;s is not.</span>
          </h2>
          <ScrollFillText
            className="mt-8 max-w-2xl text-base font-medium leading-relaxed text-neutral-100 sm:text-lg"
            text="RepoLens reads a repository the way a careful engineer would — imports, calls, routes, models — and turns unfamiliar complexity into a connected architecture you can navigate. It never executes your code, and it separates verified facts from inferences, always."
          />
          <div className="landing-reveal mt-14 grid gap-4 font-mono text-sm sm:grid-cols-3">
            {["unfamiliar repository", "static analysis", "connected architecture"].map((s, i) => (
              <div key={s} className="rl-panel rounded-2xl p-6">
                <p className="text-blue-300">0{i + 1}</p>
                <p className="mt-3 text-neutral-200">{s}</p>
                {i < 2 && <p aria-hidden="true" className="mt-2 text-neutral-500">→</p>}
              </div>
            ))}
          </div>
        </section>

        {/* Code flow demo */}
        <section id="flows" className="scroll-mt-28 pb-32 sm:pb-40">
          <p className="landing-reveal text-xs font-semibold uppercase tracking-[0.3em] text-blue-300">Code flows · demo</p>
          <h2 className="landing-reveal mt-6 max-w-3xl text-4xl font-semibold tracking-tight text-white sm:text-6xl">
            Follow every request. Understand every step.
          </h2>
          <div className="rl-panel landing-reveal mt-14 rounded-[28px] p-6 sm:p-10">
            <div className="rl-flow-line h-[3px] rounded-full" aria-hidden="true" />
            <ol className="mt-8 grid gap-4 sm:grid-cols-5">
              {FLOW.map((f, i) => (
                <li key={f.label}>
                  <button type="button" onClick={() => setFlowStep(i)} aria-pressed={flowStep === i}
                    className={`w-full rounded-2xl border p-4 text-left transition focus-visible:outline-2 focus-visible:outline-blue-400 ${
                      flowStep === i ? "border-blue-400 bg-blue-500/15" : "border-white/10 bg-white/[0.03] hover:border-white/30"
                    }`}>
                    <span className={`rl-pulse-dot inline-block h-2 w-2 rounded-full ${flowStep === i ? "bg-sky-300" : "bg-neutral-600"}`} aria-hidden="true" />
                    <p className="mt-3 text-[10px] font-semibold uppercase tracking-[0.25em] text-blue-300">{f.kind}</p>
                    <p className="mt-1 font-mono text-sm text-white">{f.label}</p>
                  </button>
                </li>
              ))}
            </ol>
            <p className="mt-6 text-sm text-neutral-300" aria-live="polite">
              <span className="font-mono text-blue-300">{FLOW[flowStep].label}</span> — {FLOW[flowStep].note}.
              In your repo, each step carries the function and line that prove it.
            </p>
          </div>
        </section>

        {/* Ask evidence */}
        <section id="ask" className="scroll-mt-28 pb-32 sm:pb-40">
          <p className="landing-reveal text-xs font-semibold uppercase tracking-[0.3em] text-blue-300">Ask RepoLens</p>
          <h2 className="landing-reveal mt-6 max-w-3xl text-4xl font-semibold tracking-tight text-white sm:text-6xl">
            Ask the codebase. Get answers with evidence.
          </h2>
          <div className="mt-14 grid gap-5 lg:grid-cols-5">
            <div className="rl-panel landing-reveal rounded-[28px] p-8 lg:col-span-3 sm:p-10">
              <p className="text-sm text-neutral-400">You ask</p>
              <p className="mt-2 text-2xl font-semibold text-white">“Where does login actually happen?”</p>
              <p className="mt-8 text-sm text-neutral-400">RepoLens answers</p>
              <p className="mt-2 leading-relaxed text-neutral-200">
                GitHub sign-in is handled in the auth route, which creates a session and links
                every project to its owner. Project pages and APIs check ownership before
                anything is shown.
              </p>
              <p className="mt-6 text-sm text-neutral-400">
                If the evidence is not in the code, RepoLens says so instead of inventing an answer.
              </p>
            </div>
            <div className="rl-panel landing-reveal rounded-[28px] p-8 lg:col-span-2 sm:p-10">
              <p className="text-xs font-semibold uppercase tracking-[0.25em] text-emerald-300">● Evidence checked</p>
              <ul className="mt-6 space-y-4 font-mono text-sm">
                <li className="rounded-xl border border-white/10 bg-black/30 p-4">
                  <span className="text-blue-300">src/auth.ts</span>
                  <span className="block text-neutral-400">lines 12–48 · session + owner link</span>
                </li>
                <li className="rounded-xl border border-white/10 bg-black/30 p-4">
                  <span className="text-blue-300">src/app/login/page.tsx</span>
                  <span className="block text-neutral-400">lines 8–21 · sign-in entry</span>
                </li>
              </ul>
              <p className="mt-6 text-sm leading-relaxed text-neutral-400">
                Citations are validated against the exact lines retrieved — click one in the
                product and you land on the code itself.
              </p>
            </div>
          </div>
        </section>

        {/* Impact */}
        <section className="pb-32 sm:pb-40">
          <p className="landing-reveal text-xs font-semibold uppercase tracking-[0.3em] text-blue-300">Impact analysis</p>
          <h2 className="landing-reveal mt-6 max-w-3xl text-4xl font-semibold tracking-tight text-white sm:text-6xl">
            Know what breaks before you change it.
          </h2>
          <div className="landing-reveal mt-14 overflow-hidden rounded-[28px] border border-white/10">
            {IMPACT.map((r) => (
              <div key={r.file} className="grid gap-2 border-b border-white/[0.07] bg-white/[0.02] p-6 last:border-0 sm:grid-cols-3 sm:items-center sm:p-8">
                <p className="font-mono text-sm text-blue-200">{r.file}</p>
                <p className="text-sm text-neutral-300">{r.hits}</p>
                <p className="text-xs font-semibold uppercase tracking-widest text-amber-300 sm:text-right">{r.level} impact</p>
              </div>
            ))}
          </div>
          <p className="landing-reveal mt-5 text-sm text-neutral-500">Example rows from the RepoLens codebase itself.</p>
        </section>

        {/* Trust */}
        <section id="trust" className="scroll-mt-28 pb-32 sm:pb-40">
          <div className="grid gap-5 sm:grid-cols-3">
            {[
              ["Static analysis only", "Your code is read, never executed by the analysis engine."],
              ["Evidence, labelled", "Verified connections are solid, inferred ones dashed — uncertainty is shown, not hidden."],
              ["Your projects stay yours", "Private repos import through your own GitHub login, and your token is never shown to the browser. Projects stay owner-scoped, and no password is ever asked."],
            ].map(([t, b]) => (
              <article key={t} className="rl-panel landing-reveal rounded-[24px] p-8">
                <h3 className="text-xl font-semibold text-white">{t}</h3>
                <p className="mt-3 leading-relaxed text-neutral-400">{b}</p>
              </article>
            ))}
          </div>
        </section>
      </main>

      {/* Final CTA + footer */}
      <footer className="mx-auto max-w-[1400px] overflow-hidden px-5 sm:px-10">
        <section className="py-28 text-center sm:py-36">
          <h2 className="landing-reveal text-5xl font-semibold leading-[1.02] tracking-tight text-white sm:text-7xl lg:text-8xl">
            Your next codebase.
            <br />
            <span className="text-neutral-400">Already has a map waiting.</span>
          </h2>
          <div className="landing-reveal mt-12 flex flex-wrap items-center justify-center gap-4">
            <MagneticLink href={ctaHref} className="inline-block rounded-full bg-blue-600 px-10 py-5 text-base font-semibold text-white hover:bg-blue-500">
              {ctaLabel} →
            </MagneticLink>
            <MagneticLink href={signedIn ? "/dashboard" : "/demo"} className="inline-block rounded-full border border-white/25 px-10 py-5 text-base font-semibold text-white hover:border-white/60">
              {signedIn ? "Open dashboard" : "Try the public demo"}
            </MagneticLink>
          </div>
          <p className="landing-reveal mt-6 text-sm text-neutral-500">Free to use. Demo needs no login; importing your own repo uses GitHub login, private repos included.</p>
        </section>
        <div className="flex flex-wrap items-center justify-between gap-4 border-t border-white/10 py-8 text-xs uppercase tracking-widest text-neutral-500">
          <span>© 2026 RepoLens</span>
          <div className="flex flex-wrap items-center gap-6">
            <Link href="/privacy" className="transition hover:text-white">Privacy</Link>
            <Link href="/demo" className="transition hover:text-white">Public demo</Link>
            <a href="https://github.com/vaibhavbuilds-dev/repolens" target="_blank" rel="noreferrer" className="transition hover:text-white">
              Open source on GitHub
            </a>
          </div>
        </div>
        <p aria-hidden="true" className="-mb-[0.18em] w-full max-w-full select-none whitespace-nowrap text-center text-[clamp(2.75rem,15.5vw,15rem)] font-bold leading-[0.85] tracking-tighter text-white/[0.13]">
          REPOLENS
        </p>
      </footer>
    </div>
  );
}
