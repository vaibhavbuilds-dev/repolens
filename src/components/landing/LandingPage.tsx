"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";
import { BrandLogo } from "@/components/BrandLogo";

const FEATURES = [
  {
    tag: "ARCHITECTURE • GRAPH",
    title: "See how it all connects",
    body: "Every file is a node, every import a line. Verified connections are solid, inferred ones are dashed — the map never pretends.",
  },
  {
    tag: "CODE FLOWS • FUNCTIONS",
    title: "Follow one request end to end",
    body: "From the button a user clicks to the database row it touches, traced function by function with evidence at each step.",
  },
  {
    tag: "ASK • CITATIONS",
    title: "Answers with receipts",
    body: "Ask questions in plain words. Every answer carries file and line references that were checked against the code itself.",
  },
  {
    tag: "IMPACT • SEARCH",
    title: "Know what breaks before you touch it",
    body: "Search the whole codebase, then see everything that depends on the file you are about to change.",
  },
];

function Plus({ className = "" }: { className?: string }) {
  return (
    <span aria-hidden="true" className={`select-none text-sm font-light text-neutral-400 ${className}`}>
      +
    </span>
  );
}

function GraphStage() {
  const nodes: Array<{ x: number; y: number; label: string; kind: string; color: string }> = [
    { x: 120, y: 110, label: "page.tsx", kind: "ENTRY", color: "#a78bfa" },
    { x: 120, y: 250, label: "login.tsx", kind: "ENTRY", color: "#a78bfa" },
    { x: 340, y: 80, label: "api/import", kind: "CONTROLLER", color: "#22d3ee" },
    { x: 340, y: 210, label: "analyzer.ts", kind: "CONTROLLER", color: "#22d3ee" },
    { x: 340, y: 340, label: "ask.ts", kind: "CONTROLLER", color: "#22d3ee" },
    { x: 580, y: 140, label: "resolver.ts", kind: "MODULE", color: "#34d399" },
    { x: 580, y: 290, label: "retrieval.ts", kind: "MODULE", color: "#34d399" },
    { x: 800, y: 210, label: "postgres", kind: "DATABASE", color: "#60a5fa" },
  ];
  const edges: Array<[number, number, boolean]> = [
    [0, 2, false],
    [0, 3, false],
    [1, 4, true],
    [2, 5, false],
    [3, 5, false],
    [3, 6, false],
    [4, 6, false],
    [5, 7, false],
    [6, 7, true],
  ];
  return (
    <svg viewBox="0 0 920 440" className="h-auto w-full" role="img" aria-label="Architecture graph showing files connected by imports">
      <defs>
        <radialGradient id="stageGlow" cx="50%" cy="45%" r="65%">
          <stop offset="0%" stopColor="#1d4ed8" stopOpacity="0.35" />
          <stop offset="60%" stopColor="#0b1026" stopOpacity="0.12" />
          <stop offset="100%" stopColor="#05070f" stopOpacity="0" />
        </radialGradient>
      </defs>
      <rect width="920" height="440" fill="url(#stageGlow)" />
      {edges.map(([a, b, dashed], i) => (
        <path
          key={i}
          d={`M ${nodes[a].x + 70} ${nodes[a].y} C ${nodes[a].x + 150} ${nodes[a].y}, ${nodes[b].x - 150} ${nodes[b].y}, ${nodes[b].x - 70} ${nodes[b].y}`}
          fill="none"
          stroke={dashed ? "#64748b" : "#3b82f6"}
          strokeWidth="1.4"
          strokeDasharray={dashed ? "4 6" : "6 8"}
          className="landing-edge"
          opacity="0.75"
        />
      ))}
      {nodes.map((n) => (
        <g key={n.label} className="landing-node">
          <rect x={n.x - 70} y={n.y - 26} width="140" height="52" rx="12" fill="#0b0f1e" stroke={n.color} strokeOpacity="0.65" />
          <text x={n.x - 56} y={n.y - 6} fill={n.color} fontSize="9" letterSpacing="1.5" fontFamily="monospace">
            {n.kind}
          </text>
          <text x={n.x - 56} y={n.y + 14} fill="#f4f4f5" fontSize="14" fontFamily="monospace">
            {n.label}
          </text>
        </g>
      ))}
    </svg>
  );
}

export function LandingPage({ signedIn }: { signedIn: boolean }) {
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const items = root.querySelectorAll(".landing-reveal");
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add("landing-reveal-visible");
            observer.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.15 },
    );
    items.forEach((item) => observer.observe(item));
    return () => observer.disconnect();
  }, []);

  const ctaHref = signedIn ? "/dashboard" : "/login";
  const ctaLabel = signedIn ? "Open dashboard" : "Continue with GitHub";

  return (
    <div ref={rootRef} className="min-h-screen bg-[#eef0f6] text-[#111318] antialiased">
      {/* Floating header — no bar, just controls */}
      <header className="fixed inset-x-0 top-0 z-40">
        <div className="mx-auto flex max-w-[1400px] items-center justify-between px-5 py-5 sm:px-10">
          <Link href="/" className="flex items-center gap-2.5 text-lg font-semibold tracking-tight">
            <BrandLogo className="h-7 w-7" />
            RepoLens
          </Link>
          <nav className="flex items-center gap-2.5">
            <a
              href="https://github.com/vaibhavbuilds-dev/repolens"
              target="_blank"
              rel="noreferrer"
              className="hidden rounded-full bg-white/80 px-5 py-2.5 text-xs font-semibold uppercase tracking-widest backdrop-blur transition hover:bg-white sm:block"
            >
              GitHub •
            </a>
            <Link
              href={ctaHref}
              className="rounded-full bg-[#111318] px-5 py-2.5 text-xs font-semibold uppercase tracking-widest text-white transition hover:bg-blue-700"
            >
              {signedIn ? "Dashboard •" : "Sign in •"}
            </Link>
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-[1400px] px-5 sm:px-10">
        {/* Hero */}
        <section className="pt-36 sm:pt-44">
          <p className="landing-reveal text-xs font-semibold uppercase tracking-[0.3em] text-neutral-500">
            Codebase understanding, without getting lost
          </p>
          <h1 className="landing-reveal mt-8 max-w-5xl text-5xl font-semibold leading-[1.02] tracking-tight sm:text-7xl lg:text-8xl">
            Understand any codebase.
            <span className="text-neutral-400"> Without getting lost.</span>
          </h1>
          <div className="landing-reveal mt-10 flex flex-wrap items-center gap-4">
            <Link
              href={ctaHref}
              className="rounded-full bg-[#111318] px-8 py-4 text-sm font-semibold text-white transition hover:-translate-y-0.5 hover:bg-blue-700"
            >
              {ctaLabel} •
            </Link>
            <p className="max-w-sm text-sm leading-relaxed text-neutral-500">
              Paste a GitHub repo link. RepoLens maps the architecture, traces the flows, and answers with citations.
            </p>
          </div>
        </section>

        {/* Stage card — colour lives here */}
        <section className="landing-reveal mt-20">
          <div className="overflow-hidden rounded-[28px] bg-[#05070f] px-4 py-10 shadow-2xl sm:px-10">
            <GraphStage />
          </div>
          <div className="mt-5 flex items-center justify-between text-xs uppercase tracking-[0.3em] text-neutral-400">
            <Plus />
            <span>Scroll to explore</span>
            <Plus />
          </div>
        </section>

        {/* Statement */}
        <section className="py-32 sm:py-44">
          <h2 className="landing-reveal max-w-4xl text-4xl font-semibold leading-tight tracking-tight sm:text-6xl">
            Writing code is easy now. <span className="text-neutral-400">Understanding someone else&apos;s is not.</span>
          </h2>
          <p className="landing-reveal mt-8 max-w-2xl text-base leading-relaxed text-neutral-500 sm:text-lg">
            RepoLens reads a repository the way a careful engineer would — imports, calls, routes, models — and turns
            it into a map you can actually navigate. It never executes your code, and it separates verified facts from
            inferences, always.
          </p>
        </section>

        {/* Features */}
        <section className="pb-32 sm:pb-44">
          <div className="landing-reveal flex flex-wrap items-end justify-between gap-6">
            <h2 className="text-5xl font-semibold tracking-tight sm:text-7xl">What it does</h2>
            <p className="max-w-xs text-xs uppercase leading-relaxed tracking-widest text-neutral-500">
              Four ways to stop guessing and start knowing
            </p>
          </div>
          <div className="mt-14 grid gap-5 sm:grid-cols-2">
            {FEATURES.map((f) => (
              <article
                key={f.title}
                className="landing-reveal group rounded-[24px] bg-white p-8 transition duration-300 hover:-translate-y-1 hover:shadow-xl sm:p-10"
              >
                <p className="text-[11px] font-semibold uppercase tracking-[0.25em] text-blue-600">{f.tag}</p>
                <h3 className="mt-5 text-2xl font-semibold tracking-tight sm:text-3xl">
                  <span className="mr-0 inline-block w-0 overflow-hidden align-baseline text-blue-600 opacity-0 transition-all duration-300 group-hover:mr-2 group-hover:w-6 group-hover:opacity-100">
                    →
                  </span>
                  {f.title}
                </h3>
                <p className="mt-4 leading-relaxed text-neutral-500">{f.body}</p>
              </article>
            ))}
          </div>
        </section>
      </main>

      {/* Dark section */}
      <section className="bg-[#05070f] text-white">
        <div className="mx-auto max-w-[1400px] px-5 py-32 sm:px-10 sm:py-44">
          <p className="landing-reveal text-xs font-semibold uppercase tracking-[0.3em] text-blue-400">
            Ask RepoLens
          </p>
          <h2 className="landing-reveal mt-8 max-w-4xl text-4xl font-semibold leading-tight tracking-tight sm:text-6xl">
            “Where does login actually happen?”
          </h2>
          <div className="landing-reveal mt-12 max-w-2xl rounded-[24px] border border-white/10 bg-white/5 p-8 backdrop-blur">
            <p className="leading-relaxed text-neutral-300">
              GitHub sign-in is handled in the auth route, which creates a session and links every project to its
              owner. Project pages check ownership before anything is shown.
            </p>
            <p className="mt-5 font-mono text-sm text-blue-300">
              src/auth.ts:12–48 · src/app/login/page.tsx:8–21
            </p>
            <p className="mt-3 text-xs uppercase tracking-widest text-emerald-400">Evidence checked</p>
          </div>
          <p className="landing-reveal mt-10 max-w-xl leading-relaxed text-neutral-400">
            If the evidence is not in the code, RepoLens says so instead of inventing an answer.
          </p>
        </div>
      </section>

      {/* Closing CTA + footer */}
      <footer className="mx-auto max-w-[1400px] overflow-hidden px-5 sm:px-10">
        <section className="py-32 text-center sm:py-40">
          <h2 className="landing-reveal text-5xl font-semibold leading-[1.02] tracking-tight sm:text-7xl lg:text-8xl">
            Ready to read
            <br />
            your next repo?
          </h2>
          <Link
            href={ctaHref}
            className="landing-reveal mt-12 inline-block rounded-full bg-[#111318] px-10 py-5 text-base font-semibold text-white transition hover:-translate-y-0.5 hover:bg-blue-700"
          >
            {ctaLabel} •
          </Link>
          <p className="landing-reveal mt-6 text-sm text-neutral-500">
            Free to use. Your projects stay yours — login is through GitHub.
          </p>
        </section>
        <div className="flex flex-wrap items-center justify-between gap-4 border-t border-neutral-300/70 py-8 text-xs uppercase tracking-widest text-neutral-500">
          <span>© 2026 RepoLens</span>
          <a
            href="https://github.com/vaibhavbuilds-dev/repolens"
            target="_blank"
            rel="noreferrer"
            className="transition hover:text-[#111318]"
          >
            Open source on GitHub
          </a>
          <Plus />
        </div>
        <p aria-hidden="true" className="-mb-[0.23em] select-none text-center text-[19vw] font-bold leading-none tracking-tighter text-[#111318]">
          REPOLENS
        </p>
      </footer>
    </div>
  );
}
