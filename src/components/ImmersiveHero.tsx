"use client";

import { useEffect, useRef } from "react";

type Point3 = { x: number; y: number; z: number };

const POINTS: Point3[] = Array.from({ length: 112 }, (_, index) => {
  const goldenAngle = Math.PI * (3 - Math.sqrt(5));
  const y = 1 - (index / 111) * 2;
  const radius = Math.sqrt(1 - y * y);
  const angle = goldenAngle * index;
  const ripple = 1 + Math.sin(index * 1.71) * 0.055;
  return {
    x: Math.cos(angle) * radius * ripple,
    y: y * ripple,
    z: Math.sin(angle) * radius * ripple,
  };
});

const LINKS = POINTS.flatMap((point, index) =>
  POINTS.slice(index + 1)
    .map((target, offset) => ({
      from: index,
      to: index + 1 + offset,
      distance: Math.hypot(point.x - target.x, point.y - target.y, point.z - target.z),
    }))
    .filter((link) => link.distance < 0.43)
);

export function ImmersiveHero() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d", { alpha: true });
    if (!canvas || !context) return;

    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let width = 0;
    let height = 0;
    let frame = 0;
    let animationId = 0;
    let pointerX = 0;
    let pointerY = 0;
    let targetX = 0;
    let targetY = 0;
    let lastTime = 0;

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      width = rect.width;
      height = rect.height;
      const ratio = Math.min(window.devicePixelRatio || 1, 1.5);
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
    };

    const onPointerMove = (event: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      targetX = ((event.clientX - rect.left) / Math.max(rect.width, 1) - 0.5) * 0.42;
      targetY = ((event.clientY - rect.top) / Math.max(rect.height, 1) - 0.5) * 0.3;
    };

    const onPointerLeave = () => {
      targetX = 0;
      targetY = 0;
    };

    const render = (time: number) => {
      const delta = Math.min((time - lastTime) / 1000 || 0.016, 0.04);
      lastTime = time;
      frame += reducedMotion ? 0 : delta * 0.18;
      pointerX += (targetX - pointerX) * 0.045;
      pointerY += (targetY - pointerY) * 0.045;

      context.clearRect(0, 0, width, height);
      const centerX = width * 0.53;
      const centerY = height * 0.51;
      const scale = Math.min(width * 0.34, height * 0.44, 310);
      const rotationY = frame + pointerX;
      const rotationX = -0.16 + pointerY;
      const sinY = Math.sin(rotationY);
      const cosY = Math.cos(rotationY);
      const sinX = Math.sin(rotationX);
      const cosX = Math.cos(rotationX);

      const projected = POINTS.map((point) => {
        const x = point.x * cosY - point.z * sinY;
        const z = point.x * sinY + point.z * cosY;
        const y = point.y * cosX - z * sinX;
        const depth = point.y * sinX + z * cosX;
        const perspective = 2.8 / (2.8 - depth * 0.52);
        return {
          x: centerX + x * scale * perspective,
          y: centerY + y * scale * perspective,
          depth,
          perspective,
        };
      });

      const halo = context.createRadialGradient(centerX, centerY, scale * 0.08, centerX, centerY, scale * 1.25);
      halo.addColorStop(0, "rgba(42, 91, 255, 0.16)");
      halo.addColorStop(0.48, "rgba(23, 65, 180, 0.07)");
      halo.addColorStop(1, "rgba(4, 8, 20, 0)");
      context.fillStyle = halo;
      context.fillRect(0, 0, width, height);

      for (const link of LINKS) {
        const a = projected[link.from];
        const b = projected[link.to];
        const depth = (a.depth + b.depth) / 2;
        const opacity = Math.max(0.045, 0.22 + depth * 0.11);
        context.beginPath();
        context.moveTo(a.x, a.y);
        context.lineTo(b.x, b.y);
        context.strokeStyle = `rgba(91, 151, 255, ${opacity})`;
        context.lineWidth = depth > 0.25 ? 1.15 : 0.7;
        context.stroke();
      }

      projected
        .slice()
        .sort((a, b) => a.depth - b.depth)
        .forEach((point, index) => {
          const radius = Math.max(1, 1.5 * point.perspective);
          const opacity = Math.max(0.2, 0.48 + point.depth * 0.32);
          context.beginPath();
          context.arc(point.x, point.y, radius, 0, Math.PI * 2);
          context.fillStyle = `rgba(132, 190, 255, ${opacity})`;
          context.shadowColor = "rgba(57, 126, 255, 0.8)";
          context.shadowBlur = point.depth > 0.15 ? 12 : 4;
          context.fill();
          context.shadowBlur = 0;
          if (index % 19 === 0 && point.depth > 0) {
            context.beginPath();
            context.arc(point.x, point.y, radius + 4, 0, Math.PI * 2);
            context.strokeStyle = "rgba(108, 235, 255, 0.28)";
            context.lineWidth = 1;
            context.stroke();
          }
        });

      for (let ring = 0; ring < 3; ring += 1) {
        context.save();
        context.translate(centerX, centerY);
        context.rotate(rotationY * (ring % 2 === 0 ? 0.14 : -0.1) + ring * 0.7);
        context.scale(1, 0.28 + ring * 0.08);
        context.beginPath();
        context.ellipse(0, 0, scale * (1.08 + ring * 0.1), scale * 0.92, 0, 0, Math.PI * 2);
        context.strokeStyle = `rgba(73, 129, 255, ${0.16 - ring * 0.035})`;
        context.lineWidth = 1;
        context.stroke();
        context.restore();
      }

      if (!reducedMotion) animationId = window.requestAnimationFrame(render);
    };

    resize();
    render(0);
    window.addEventListener("resize", resize);
    canvas.addEventListener("pointermove", onPointerMove);
    canvas.addEventListener("pointerleave", onPointerLeave);

    return () => {
      window.cancelAnimationFrame(animationId);
      window.removeEventListener("resize", resize);
      canvas.removeEventListener("pointermove", onPointerMove);
      canvas.removeEventListener("pointerleave", onPointerLeave);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="immersive-hero-canvas"
    />
  );
}
