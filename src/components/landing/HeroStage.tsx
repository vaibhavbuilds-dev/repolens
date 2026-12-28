"use client";

import { useEffect, useRef, useState } from "react";

/**
 * Immersive 3D architecture environment for the landing hero.
 *
 * Real three-dimensional scene rendered on canvas (no WebGL dependency):
 * demo modules live at (x, y, z) coordinates, the camera orbits slowly and
 * leans with the pointer, and every frame is a true perspective projection
 * with depth sorting — near modules are larger, brighter and drawn last.
 * Hovering a node highlights its relationships; clicking selects it and
 * shows its metadata. Verified connections are solid with directional
 * pulses, inferred ones stay dashed, exactly as in the product.
 *
 * Why canvas instead of Three.js: one hero scene does not earn a ~600 KB
 * dependency; this projection gives genuine dimensionality at a fraction
 * of the cost, with no preload gate. Labelled demo data, not a real repo.
 *
 * Performance / accessibility contract:
 * - Rendering pauses off-screen or when the tab is hidden; full cleanup.
 * - DPR capped, particle count device-aware, parallax fine-pointer only.
 * - prefers-reduced-motion or no canvas: static SVG graph (below).
 * - Node selection also available via keyboard-focusable buttons.
 */

type Node3D = {
  x: number; y: number; z: number;
  label: string; kind: string; color: string; detail: string;
};

const NODES: Node3D[] = [
  { x: -330, y: -90, z: 60, label: "page.tsx", kind: "ENTRY", color: "#a78bfa", detail: "Landing entry — renders the first screen and links into the dashboard." },
  { x: -330, y: 80, z: -40, label: "login.tsx", kind: "ENTRY", color: "#a78bfa", detail: "Sign-in entry — hands off to the GitHub auth route." },
  { x: -110, y: -140, z: -90, label: "api/import", kind: "CONTROLLER", color: "#22d3ee", detail: "Import controller — validates the repo URL and starts analysis." },
  { x: -110, y: 0, z: 110, label: "analyzer.ts", kind: "CONTROLLER", color: "#22d3ee", detail: "Analysis engine — parses files and extracts symbols, never executes code." },
  { x: -110, y: 140, z: -20, label: "ask.ts", kind: "CONTROLLER", color: "#22d3ee", detail: "Ask controller — retrieves evidence chunks and verifies citations." },
  { x: 140, y: -70, z: 40, label: "resolver.ts", kind: "MODULE", color: "#34d399", detail: "Dependency resolver — maps imports to files, marks the uncertain ones inferred." },
  { x: 140, y: 90, z: 90, label: "retrieval.ts", kind: "MODULE", color: "#34d399", detail: "Retrieval module — BM25 search over indexed code chunks." },
  { x: 350, y: 0, z: -110, label: "postgres", kind: "DATABASE", color: "#60a5fa", detail: "Postgres — projects, files, symbols and evidence, owner-scoped." },
];

// [from, to, inferred] — solid = verified, dashed = inferred, as everywhere.
const EDGES: Array<[number, number, boolean]> = [
  [0, 2, false], [0, 3, false], [1, 4, true], [2, 5, false], [3, 5, false],
  [3, 6, false], [4, 6, false], [5, 7, false], [6, 7, true],
];

const VIEW_W = 920;
const VIEW_H = 480;
const FOCAL = 620;

function GraphStageSvg() {
  return (
    <svg viewBox={`0 0 ${VIEW_W} ${VIEW_H}`} className="h-auto w-full" role="img"
      aria-label="Demo architecture graph showing files connected by imports">
      {EDGES.map(([a, b, dashed], i) => (
        <line key={i} x1={VIEW_W / 2 + NODES[a].x + 70} y1={VIEW_H / 2 + NODES[a].y}
          x2={VIEW_W / 2 + NODES[b].x - 70} y2={VIEW_H / 2 + NODES[b].y}
          stroke={dashed ? "#64748b" : "#3b82f6"} strokeWidth="1.4"
          strokeDasharray={dashed ? "4 6" : undefined} opacity="0.75" />
      ))}
      {NODES.map((n) => (
        <g key={n.label}>
          <rect x={VIEW_W / 2 + n.x - 70} y={VIEW_H / 2 + n.y - 26} width="140" height="52" rx="12"
            fill="#0b0f1e" stroke={n.color} strokeOpacity="0.65" />
          <text x={VIEW_W / 2 + n.x - 56} y={VIEW_H / 2 + n.y - 6} fill={n.color} fontSize="9" letterSpacing="1.5" fontFamily="monospace">{n.kind}</text>
          <text x={VIEW_W / 2 + n.x - 56} y={VIEW_H / 2 + n.y + 14} fill="#f4f4f5" fontSize="14" fontFamily="monospace">{n.label}</text>
        </g>
      ))}
    </svg>
  );
}

export function HeroStage() {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [canvasOk, setCanvasOk] = useState(false);
  const [selected, setSelected] = useState<number | null>(3);
  const selectedRef = useRef<number | null>(3);
  const hoverRef = useRef<number | null>(null);

  useEffect(() => { selectedRef.current = selected; }, [selected]);

  useEffect(() => {
    const wrap = wrapRef.current;
    const canvas = canvasRef.current;
    if (!wrap || !canvas) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    setCanvasOk(true);

    const finePointer = window.matchMedia("(pointer: fine)").matches;
    const small = window.innerWidth < 640;
    let raf = 0, running = false, visible = false, width = 0;
    const cam = { yaw: 0, pitch: 0, tYaw: 0, tPitch: 0 };
    const start = performance.now();
    let projected: Array<{ x: number; y: number; s: number; depth: number }> = [];

    const particles = Array.from({ length: small ? 26 : 70 }, (_, i) => ({
      x: ((i * 197.3) % 900) - 450, y: ((i * 113.7) % 440) - 220,
      z: ((i * 67) % 360) - 180, r: 0.7 + ((i * 13) % 10) / 7,
    }));

    const resize = () => {
      const rect = wrap.getBoundingClientRect();
      width = rect.width;
      const height = (rect.width * VIEW_H) / VIEW_W;
      const dpr = Math.min(window.devicePixelRatio || 1, small ? 1.5 : 2);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      canvas.style.height = `${height}px`;
      canvas.dataset.dpr = String(dpr);
    };

    // Rotate around Y (orbit) then X (pitch), then perspective-divide.
    const project = (x: number, y: number, z: number, yaw: number, pitch: number) => {
      const cy = Math.cos(yaw), sy = Math.sin(yaw);
      const x1 = x * cy + z * sy;
      const z1 = -x * sy + z * cy;
      const cp = Math.cos(pitch), sp = Math.sin(pitch);
      const y2 = y * cp - z1 * sp;
      const z2 = y * sp + z1 * cp;
      const s = FOCAL / (FOCAL + z2 + 160);
      return { x: VIEW_W / 2 + x1 * s, y: VIEW_H / 2 + y2 * s, s, depth: z2 };
    };

    const draw = (now: number) => {
      if (!running) return;
      const t = now - start;
      // Slow orbital drift + pointer lean, eased.
      const orbitYaw = Math.sin(t / 9000) * 0.16;
      cam.yaw += (orbitYaw + cam.tYaw - cam.yaw) * 0.04;
      cam.pitch += (cam.tPitch - cam.pitch) * 0.04;

      const dpr = Number(canvas.dataset.dpr || 1);
      const unit = (width / VIEW_W) * dpr;
      ctx.setTransform(unit, 0, 0, unit, 0, 0);
      ctx.clearRect(0, 0, VIEW_W, VIEW_H);

      const glow = ctx.createRadialGradient(VIEW_W / 2, VIEW_H * 0.45, 40, VIEW_W / 2, VIEW_H * 0.45, VIEW_W * 0.6);
      glow.addColorStop(0, "rgba(37,69,232,0.30)");
      glow.addColorStop(0.6, "rgba(11,16,38,0.10)");
      glow.addColorStop(1, "rgba(5,7,15,0)");
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, VIEW_W, VIEW_H);

      for (const p of particles) {
        const q = project(p.x, p.y, p.z, cam.yaw, cam.pitch);
        ctx.beginPath();
        ctx.arc(q.x, q.y, p.r * q.s, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(147,197,253,${0.05 + q.s * 0.16})`;
        ctx.fill();
      }

      projected = NODES.map((n) => {
        const bob = Math.sin(t / 2400 + n.x / 160 + n.z / 90) * 5;
        return project(n.x, n.y + bob, n.z, cam.yaw, cam.pitch);
      });

      const active = hoverRef.current ?? selectedRef.current;
      EDGES.forEach(([a, b, inferred], i) => {
        const pa = projected[a], pb = projected[b];
        const lit = active === null || active === a || active === b;
        const x1 = pa.x + 66 * pa.s, x2 = pb.x - 66 * pb.s;
        const cx = (x1 + x2) / 2, cy2 = (pa.y + pb.y) / 2 - 30;
        ctx.beginPath();
        ctx.moveTo(x1, pa.y);
        ctx.quadraticCurveTo(cx, cy2, x2, pb.y);
        ctx.strokeStyle = inferred
          ? `rgba(148,163,184,${lit ? 0.85 : 0.18})`
          : `rgba(59,130,246,${lit ? 0.9 : 0.16})`;
        ctx.lineWidth = lit && active !== null ? 2 : 1.4;
        ctx.setLineDash(inferred ? [4, 6] : []);
        ctx.stroke();
        ctx.setLineDash([]);
        if (!inferred && lit) {
          const u = (t * 0.00016 + i * 0.17) % 1, v = 1 - u;
          const px = v * v * x1 + 2 * v * u * cx + u * u * x2;
          const py = v * v * pa.y + 2 * v * u * cy2 + u * u * pb.y;
          const fade = Math.sin(u * Math.PI);
          ctx.beginPath(); ctx.arc(px, py, 2.8, 0, Math.PI * 2);
          ctx.fillStyle = `rgba(125,211,252,${0.95 * fade})`; ctx.fill();
          ctx.beginPath(); ctx.arc(px, py, 8, 0, Math.PI * 2);
          ctx.fillStyle = `rgba(56,189,248,${0.16 * fade})`; ctx.fill();
        }
      });

      const order = NODES.map((n, i) => ({ n, i })).sort((p, q) => projected[q.i].depth - projected[p.i].depth);
      for (const { n, i } of order) {
        const p = projected[i];
        const w = 138 * p.s, h = 52 * p.s, x = p.x - w / 2, y = p.y - h / 2;
        const isActive = active === i;
        const dim = active !== null && !isActive &&
          !EDGES.some(([a, b]) => (a === active && b === i) || (b === active && a === i));
        ctx.globalAlpha = dim ? 0.35 : 0.55 + p.s * 0.45;
        const halo = ctx.createRadialGradient(p.x, p.y, 4, p.x, p.y, w * 0.75);
        halo.addColorStop(0, `${n.color}${isActive ? "4d" : "26"}`);
        halo.addColorStop(1, `${n.color}00`);
        ctx.fillStyle = halo;
        ctx.fillRect(p.x - w * 0.75, p.y - w * 0.75, w * 1.5, w * 1.5);
        ctx.beginPath();
        ctx.roundRect(x, y, w, h, 12 * p.s);
        ctx.fillStyle = "rgba(10,14,28,0.94)"; ctx.fill();
        ctx.strokeStyle = n.color;
        ctx.lineWidth = isActive ? 2 : 1.1;
        ctx.stroke();
        ctx.fillStyle = n.color;
        ctx.font = `${9 * p.s}px ui-monospace, monospace`;
        ctx.fillText(n.kind, x + 14 * p.s, y + 20 * p.s);
        ctx.fillStyle = "#f4f4f5";
        ctx.font = `${14 * p.s}px ui-monospace, monospace`;
        ctx.fillText(n.label, x + 14 * p.s, y + 40 * p.s);
        ctx.globalAlpha = 1;
      }
      raf = requestAnimationFrame(draw);
    };

    const setRunning = () => {
      const should = visible && !document.hidden;
      if (should && !running) { running = true; raf = requestAnimationFrame(draw); }
      else if (!should && running) { running = false; cancelAnimationFrame(raf); }
    };
    const hit = (event: PointerEvent) => {
      const rect = wrap.getBoundingClientRect();
      const mx = ((event.clientX - rect.left) / rect.width) * VIEW_W;
      const my = ((event.clientY - rect.top) / rect.height) * VIEW_H;
      let best: number | null = null, bestD = 1e9;
      projected.forEach((p, i) => {
        const d = Math.hypot(p.x - mx, p.y - my);
        if (d < 78 * p.s && d < bestD) { bestD = d; best = i; }
      });
      return best;
    };
    const onMove = (event: PointerEvent) => {
      const rect = wrap.getBoundingClientRect();
      cam.tYaw = ((event.clientX - rect.left) / rect.width - 0.5) * 0.55;
      cam.tPitch = ((event.clientY - rect.top) / rect.height - 0.5) * -0.3;
      hoverRef.current = hit(event);
      canvas.style.cursor = hoverRef.current !== null ? "pointer" : "";
    };
    const onLeave = () => { cam.tYaw = 0; cam.tPitch = 0; hoverRef.current = null; };
    const onClick = (event: PointerEvent) => {
      const i = hit(event);
      if (i !== null) setSelected(i);
    };
    const onVis = () => setRunning();

    resize();
    const ro = new ResizeObserver(resize); ro.observe(wrap);
    const io = new IntersectionObserver((e) => { visible = e[0]?.isIntersecting ?? false; setRunning(); }, { threshold: 0.05 });
    io.observe(wrap);
    document.addEventListener("visibilitychange", onVis);
    if (finePointer) {
      wrap.addEventListener("pointermove", onMove);
      wrap.addEventListener("pointerleave", onLeave);
      wrap.addEventListener("click", onClick);
    }
    return () => {
      running = false; cancelAnimationFrame(raf);
      ro.disconnect(); io.disconnect();
      document.removeEventListener("visibilitychange", onVis);
      wrap.removeEventListener("pointermove", onMove);
      wrap.removeEventListener("pointerleave", onLeave);
      wrap.removeEventListener("click", onClick);
    };
  }, []);

  const sel = selected !== null ? NODES[selected] : null;
  return (
    <div>
      <div ref={wrapRef} className="relative">
        <span className="absolute left-1 top-0 z-10 rounded-full border border-white/15 bg-white/5 px-3 py-1 text-[10px] font-semibold uppercase tracking-[0.25em] text-neutral-300">
          Demo graph — hover, click a module
        </span>
        <canvas ref={canvasRef} className={canvasOk ? "block w-full" : "hidden"} role="img"
          aria-label="Interactive demo 3D architecture graph. Use the module buttons below to select a node." />
        {!canvasOk && <GraphStageSvg />}
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-2" role="group" aria-label="Demo modules">
        {NODES.map((n, i) => (
          <button key={n.label} type="button" onClick={() => setSelected(i)} aria-pressed={selected === i}
            className={`rounded-full border px-3 py-1.5 font-mono text-xs transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-400 ${
              selected === i ? "border-blue-400 bg-blue-500/20 text-white" : "border-white/15 bg-white/5 text-neutral-300 hover:border-white/40"
            }`}>
            {n.label}
          </button>
        ))}
      </div>
      {sel && (
        <p className="mt-4 max-w-2xl text-sm leading-relaxed text-neutral-300" aria-live="polite">
          <span className="font-mono text-blue-300">{sel.kind} · {sel.label}</span>
          {" — "}{sel.detail}{" "}
          <span className="text-neutral-500">Solid line = verified connection, dashed = inferred.</span>
        </p>
      )}
    </div>
  );
}
