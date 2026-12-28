"use client";

import Link from "next/link";
import { useEffect, useRef, type ReactNode } from "react";

/**
 * Landing motion primitives. Every one of them is inert for
 * prefers-reduced-motion users, magnetic pull is fine-pointer only, and
 * scroll work runs through a single rAF-throttled listener that only
 * exists while its section is near the viewport.
 */

function reducedMotion() {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** Pill CTA that leans a few pixels toward the cursor, then springs back. */
export function MagneticLink({
  href,
  className = "",
  children,
}: {
  href: string;
  className?: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLAnchorElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el || reducedMotion()) return;
    if (!window.matchMedia("(pointer: fine)").matches) return;

    const onMove = (event: PointerEvent) => {
      const rect = el.getBoundingClientRect();
      const dx = event.clientX - (rect.left + rect.width / 2);
      const dy = event.clientY - (rect.top + rect.height / 2);
      const pull = 0.22;
      const max = 7;
      const x = Math.max(-max, Math.min(max, dx * pull));
      const y = Math.max(-max, Math.min(max, dy * pull));
      el.style.transform = `translate(${x}px, ${y}px)`;
    };
    const onLeave = () => {
      el.style.transform = "";
    };
    el.addEventListener("pointermove", onMove);
    el.addEventListener("pointerleave", onLeave);
    return () => {
      el.removeEventListener("pointermove", onMove);
      el.removeEventListener("pointerleave", onLeave);
      el.style.transform = "";
    };
  }, []);

  return (
    <Link
      ref={ref}
      href={href}
      className={`landing-magnetic ${className}`}
    >
      {children}
    </Link>
  );
}

/**
 * Paragraph whose words fill from pale to full as it scrolls through the
 * viewport — reading pace made visible. Full opacity with no JS, for
 * reduced motion, and once scrolled past.
 */
export function ScrollFillText({
  text,
  className = "",
}: {
  text: string;
  className?: string;
}) {
  const ref = useRef<HTMLParagraphElement>(null);
  const words = text.split(" ");

  useEffect(() => {
    const el = ref.current;
    if (!el || reducedMotion()) return;
    const spans = Array.from(el.querySelectorAll<HTMLElement>("[data-fill-word]"));
    if (spans.length === 0) return;

    let raf = 0;
    let listening = false;

    const update = () => {
      raf = 0;
      const rect = el.getBoundingClientRect();
      const vh = window.innerHeight;
      const progress = Math.min(
        1,
        Math.max(0, (vh * 0.95 - rect.top) / (rect.height + vh * 0.25)),
      );
      const lit = progress * spans.length;
      spans.forEach((span, i) => {
        const local = Math.min(1, Math.max(0, lit - i));
        span.style.opacity = String(0.45 + local * 0.55);
      });
    };
    const onScroll = () => {
      if (!raf) raf = requestAnimationFrame(update);
    };
    const setListening = (on: boolean) => {
      if (on === listening) return;
      listening = on;
      if (on) {
        window.addEventListener("scroll", onScroll, { passive: true });
        onScroll();
      } else {
        window.removeEventListener("scroll", onScroll);
        if (raf) cancelAnimationFrame(raf);
        raf = 0;
      }
    };

    const observer = new IntersectionObserver(
      (entries) => setListening(entries[0]?.isIntersecting ?? false),
      { rootMargin: "20% 0px" },
    );
    observer.observe(el);
    return () => {
      observer.disconnect();
      setListening(false);
    };
  }, []);

  return (
    <p ref={ref} className={className}>
      {words.map((word, i) => (
        <span key={i} data-fill-word>
          {word}
          {i < words.length - 1 ? " " : ""}
        </span>
      ))}
    </p>
  );
}

/**
 * A blue ribbon that draws itself behind the statement section as the
 * reader scrolls — connective tissue, not decoration over content.
 * Fully drawn (faint) for reduced motion / no JS.
 */
export function ScrollRibbon() {
  const pathRef = useRef<SVGPathElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const path = pathRef.current;
    const wrap = wrapRef.current;
    if (!path || !wrap || reducedMotion()) return;
    const length = path.getTotalLength();
    path.style.strokeDasharray = String(length);
    path.style.strokeDashoffset = String(length);

    let raf = 0;
    let listening = false;
    const update = () => {
      raf = 0;
      const rect = wrap.getBoundingClientRect();
      const vh = window.innerHeight;
      const progress = Math.min(
        1,
        Math.max(0, (vh - rect.top) / (rect.height + vh * 0.6)),
      );
      path.style.strokeDashoffset = String(length * (1 - progress));
    };
    const onScroll = () => {
      if (!raf) raf = requestAnimationFrame(update);
    };
    const setListening = (on: boolean) => {
      if (on === listening) return;
      listening = on;
      if (on) {
        window.addEventListener("scroll", onScroll, { passive: true });
        onScroll();
      } else {
        window.removeEventListener("scroll", onScroll);
        if (raf) cancelAnimationFrame(raf);
        raf = 0;
      }
    };
    const observer = new IntersectionObserver(
      (entries) => setListening(entries[0]?.isIntersecting ?? false),
      { rootMargin: "30% 0px" },
    );
    observer.observe(wrap);
    return () => {
      observer.disconnect();
      setListening(false);
    };
  }, []);

  return (
    <div
      ref={wrapRef}
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 -z-0 overflow-hidden"
    >
      <svg
        viewBox="0 0 1200 520"
        preserveAspectRatio="none"
        className="h-full w-full opacity-70"
      >
        <defs>
          <linearGradient id="ribbonStroke" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#2545e8" />
            <stop offset="55%" stopColor="#38bdf8" />
            <stop offset="100%" stopColor="#34d399" />
          </linearGradient>
        </defs>
        <path
          ref={pathRef}
          d="M -40 420 C 220 120, 420 560, 640 300 S 1020 60, 1240 260"
          fill="none"
          stroke="url(#ribbonStroke)"
          strokeWidth="2.5"
          strokeLinecap="round"
          opacity="0.55"
        />
      </svg>
    </div>
  );
}
