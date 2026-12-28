"use client";

import { useEffect, useRef, useState } from "react";

/**
 * Interactive 3D-feeling architecture stage for the landing hero.
 *
 * A lightweight canvas scene (no WebGL, no new dependency): demo nodes sit
 * at different depths, edges are curved, pulses travel along verified
 * connections, and the camera leans subtly toward the pointer. This is a
 * labelled demo graph, not real repository data.
 *
 * Performance / accessibility contract:
 * - Rendering pauses when the stage is off-screen or the tab is hidden.
 * - Device pixel ratio is capped; particle count drops on small screens.
 * - Pointer parallax only on fine pointers (mouse/trackpad), never touch.
 * - prefers-reduced-motion, or no canvas support, keeps the static SVG
 *   graph below (its CSS animation is disabled for reduced motion).
 * - All listeners, observers and the animation frame are cleaned up.
 */

type StageNode = {
  x: number;
  y: number;
  z: number; // -1 (far) .. 1 (near)
  label: string;
  kind: string;
  color: string;
};

const NODES: StageNode[] = [
  { x: 120, y: 110, z: 0.55, label: "page.tsx", kind: "ENTRY", color: "#a78bfa" },
  { x: 120, y: 250, z: 0.35, label: "login.tsx", kind: "ENTRY", color: "#a78bfa" },
  { x: 340, y: 80, z: 0.1, label: "api/import", kind: "CONTROLLER", color: "#22d3ee" },
  { x: 340, y: 210, z: 0.75, label: "analyzer.ts", kind: "CONTROLLER", color: "#22d3ee" },
  { x: 340, y: 340, z: -0.1, label: "ask.ts", kind: "CONTROLLER", color: "#22d3ee" },
  { x: 580, y: 140, z: 0.3, label: "resolver.ts", kind: "MODULE", color: "#34d399" },
  { x: 580, y: 290, z: 0.6, label: "retrieval.ts", kind: "MODULE", color: "#34d399" },
  { x: 800, y: 210, z: -0.35, label: "postgres", kind: "DATABASE", color: "#60a5fa" },
];

// [from, to, inferred] — solid = verified, dashed = inferred, as everywhere.
const EDGES: Array<[number, number, boolean]> = [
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

const VIEW_W = 920;
const VIEW_H = 440;

/** Static SVG graph — the fallback, and the reduced-motion experience. */
function GraphStageSvg() {
  return (
    <svg
      viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
      className="h-auto w-full"
      role="img"
      aria-label="Demo architecture graph showing files connected by imports"
    >
      <defs>
        <radialGradient id="stageGlow" cx="50%" cy="45%" r="65%">
          <stop offset="0%" stopColor="#1d4ed8" stopOpacity="0.35" />
          <stop offset="60%" stopColor="#0b1026" stopOpacity="0.12" />
          <stop offset="100%" stopColor="#05070f" stopOpacity="0" />
        </radialGradient>
      </defs>
      <rect width={VIEW_W} height={VIEW_H} fill="url(#stageGlow)" />
      {EDGES.map(([a, b, dashed], i) => (
        <path
          key={i}
          d={`M ${NODES[a].x + 70} ${NODES[a].y} C ${NODES[a].x + 150} ${NODES[a].y}, ${NODES[b].x - 150} ${NODES[b].y}, ${NODES[b].x - 70} ${NODES[b].y}`}
          fill="none"
          stroke={dashed ? "#64748b" : "#3b82f6"}
          strokeWidth="1.4"
          strokeDasharray={dashed ? "4 6" : "6 8"}
          className="landing-edge"
          opacity="0.75"
        />
      ))}
      {NODES.map((n) => (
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

export function HeroStage() {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [canvasOk, setCanvasOk] = useState(false);

  useEffect(() => {
    const wrap = wrapRef.current;
    const canvas = canvasRef.current;
    if (!wrap || !canvas) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    setCanvasOk(true);

    const finePointer = window.matchMedia("(pointer: fine)").matches;
    let raf = 0;
    let running = false;
    let visible = false;
    let width = 0;
    let height = 0;
    let dpr = 1;
    const cam = { x: 0, y: 0, tx: 0, ty: 0 };
    const start = performance.now();

    // Ambient depth particles, seeded once; fewer on small screens.
    const particleCount = window.innerWidth < 640 ? 18 : 44;
    const particles = Array.from({ length: particleCount }, (_, i) => ({
      x: ((i * 197.3) % VIEW_W) + ((i * 37) % 40),
      y: ((i * 113.7) % VIEW_H) + ((i * 53) % 30),
      z: -1 + ((i * 29) % 100) / 50,
      r: 0.8 + ((i * 13) % 10) / 6,
    }));

    const resize = () => {
      const rect = wrap.getBoundingClientRect();
      width = rect.width;
      height = (rect.width * VIEW_H) / VIEW_W;
      dpr = Math.min(window.devicePixelRatio || 1, window.innerWidth < 640 ? 1.5 : 2);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      canvas.style.height = `${height}px`;
    };

    const project = (x: number, y: number, z: number, t: number) => {
      const depth = 1 + z * 0.16;
      const driftX = Math.sin(t / 2600 + z * 2.1 + x / 300) * 4 * depth;
      const driftY = Math.cos(t / 3200 + z * 1.7 + y / 260) * 3.5 * depth;
      const px = VIEW_W / 2 + (x - VIEW_W / 2) * depth + cam.x * (14 + z * 22) + driftX;
      const py = VIEW_H / 2 + (y - VIEW_H / 2) * depth + cam.y * (10 + z * 16) + driftY;
      return { x: px, y: py, scale: depth };
    };

    const draw = (now: number) => {
      if (!running) return;
      const t = now - start;
      cam.x += (cam.tx - cam.x) * 0.045;
      cam.y += (cam.ty - cam.y) * 0.045;

      const unit = (width / VIEW_W) * dpr;
      ctx.setTransform(unit, 0, 0, unit, 0, 0);
      ctx.clearRect(0, 0, VIEW_W, VIEW_H);

      // Ambient glow, leaning with the camera.
      const glow = ctx.createRadialGradient(
        VIEW_W / 2 + cam.x * 60,
        VIEW_H * 0.45 + cam.y * 40,
        40,
        VIEW_W / 2,
        VIEW_H * 0.45,
        VIEW_W * 0.62,
      );
      glow.addColorStop(0, "rgba(29,78,216,0.34)");
      glow.addColorStop(0.6, "rgba(11,16,38,0.12)");
      glow.addColorStop(1, "rgba(5,7,15,0)");
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, VIEW_W, VIEW_H);

      // Depth particles.
      for (const p of particles) {
        const q = project(p.x, p.y, p.z, t);
        ctx.beginPath();
        ctx.arc(q.x, q.y, p.r * q.scale, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(147,197,253,${0.1 + (p.z + 1) * 0.11})`;
        ctx.fill();
      }

      const projected = NODES.map((n) => project(n.x, n.y, n.z, t));

      // Curved edges; a pulse travels each verified connection.
      EDGES.forEach(([a, b, inferred], i) => {
        const pa = projected[a];
        const pb = projected[b];
        const x1 = pa.x + 70 * pa.scale;
        const x2 = pb.x - 70 * pb.scale;
        const cx = (x1 + x2) / 2;
        const cy = (pa.y + pb.y) / 2 - 26 - Math.abs(pb.y - pa.y) * 0.12;
        ctx.beginPath();
        ctx.moveTo(x1, pa.y);
        ctx.quadraticCurveTo(cx, cy, x2, pb.y);
        ctx.strokeStyle = inferred ? "rgba(100,116,139,0.8)" : "rgba(59,130,246,0.75)";
        ctx.lineWidth = 1.4;
        ctx.setLineDash(inferred ? [4, 6] : []);
        ctx.stroke();
        ctx.setLineDash([]);

        if (!inferred) {
          const speed = 0.00016;
          const u = (t * speed + i * 0.17) % 1;
          const v = 1 - u;
          const px = v * v * x1 + 2 * v * u * cx + u * u * x2;
          const py = v * v * pa.y + 2 * v * u * cy + u * u * pb.y;
          const fade = Math.sin(u * Math.PI);
          ctx.beginPath();
          ctx.arc(px, py, 2.6, 0, Math.PI * 2);
          ctx.fillStyle = `rgba(125,211,252,${0.9 * fade})`;
          ctx.fill();
          ctx.beginPath();
          ctx.arc(px, py, 7, 0, Math.PI * 2);
          ctx.fillStyle = `rgba(56,189,248,${0.18 * fade})`;
          ctx.fill();
        }
      });

      // Nodes, far to near so depth reads correctly.
      const order = NODES.map((n, i) => ({ n, i })).sort((p, q) => p.n.z - q.n.z);
      for (const { n, i } of order) {
        const p = projected[i];
        const w = 140 * p.scale;
        const h = 52 * p.scale;
        const x = p.x - w / 2;
        const y = p.y - h / 2;

        const halo = ctx.createRadialGradient(p.x, p.y, 4, p.x, p.y, w * 0.72);
        halo.addColorStop(0, `${n.color}2e`);
        halo.addColorStop(1, `${n.color}00`);
        ctx.fillStyle = halo;
        ctx.fillRect(p.x - w * 0.72, p.y - w * 0.72, w * 1.44, w * 1.44);

        ctx.beginPath();
        ctx.roundRect(x, y, w, h, 12 * p.scale);
        ctx.fillStyle = "rgba(11,15,30,0.92)";
        ctx.fill();
        ctx.strokeStyle = n.color;
        ctx.globalAlpha = 0.45 + (n.z + 1) * 0.18;
        ctx.lineWidth = 1.1;
        ctx.stroke();
        ctx.globalAlpha = 1;

        ctx.fillStyle = n.color;
        ctx.font = `${9 * p.scale}px ui-monospace, monospace`;
        ctx.fillText(n.kind, x + 14 * p.scale, y + 20 * p.scale);
        ctx.fillStyle = "#f4f4f5";
        ctx.font = `${14 * p.scale}px ui-monospace, monospace`;
        ctx.fillText(n.label, x + 14 * p.scale, y + 40 * p.scale);
      }

      raf = requestAnimationFrame(draw);
    };

    const setRunning = () => {
      const shouldRun = visible && !document.hidden;
      if (shouldRun && !running) {
        running = true;
        raf = requestAnimationFrame(draw);
      } else if (!shouldRun && running) {
        running = false;
        cancelAnimationFrame(raf);
      }
    };

    const onPointerMove = (event: PointerEvent) => {
      const rect = wrap.getBoundingClientRect();
      cam.tx = ((event.clientX - rect.left) / rect.width - 0.5) * 2;
      cam.ty = ((event.clientY - rect.top) / rect.height - 0.5) * 2;
    };
    const onPointerLeave = () => {
      cam.tx = 0;
      cam.ty = 0;
    };
    const onVisibility = () => setRunning();

    resize();
    const resizeObserver = new ResizeObserver(() => resize());
    resizeObserver.observe(wrap);
    const intersection = new IntersectionObserver(
      (entries) => {
        visible = entries[0]?.isIntersecting ?? false;
        setRunning();
      },
      { threshold: 0.05 },
    );
    intersection.observe(wrap);
    document.addEventListener("visibilitychange", onVisibility);
    if (finePointer) {
      wrap.addEventListener("pointermove", onPointerMove);
      wrap.addEventListener("pointerleave", onPointerLeave);
    }

    return () => {
      running = false;
      cancelAnimationFrame(raf);
      resizeObserver.disconnect();
      intersection.disconnect();
      document.removeEventListener("visibilitychange", onVisibility);
      wrap.removeEventListener("pointermove", onPointerMove);
      wrap.removeEventListener("pointerleave", onPointerLeave);
    };
  }, []);

  return (
    <div ref={wrapRef} className="relative">
      <span className="absolute left-1 top-0 z-10 rounded-full border border-white/15 bg-white/5 px-3 py-1 text-[10px] font-semibold uppercase tracking-[0.25em] text-neutral-300">
        Demo graph
      </span>
      {/* One canvas element throughout, so the effect's listeners and
          sizing stay attached when it replaces the SVG fallback. */}
      <canvas
        ref={canvasRef}
        className={canvasOk ? "block w-full" : "hidden"}
        role="img"
        aria-label="Demo architecture graph showing files connected by imports"
      />
      {!canvasOk && <GraphStageSvg />}
    </div>
  );
}
