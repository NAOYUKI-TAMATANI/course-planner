"use client";

import { useEffect, useRef } from "react";

const colors = ["#ffd76a", "#ff86b7", "#8edbff", "#a4f0c1", "#d3b4ff", "#ffffff"];

export default function GraduationParticles() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    // Canvasと描画の基準時刻を準備する。
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !context) return;

    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const startedAt = performance.now();
    let width = 0;
    let height = 0;
    let frame = 0;

    const draw = (now: number) => {
      const seconds = (now - startedAt) / 1000;
      const reduced = motion.matches;
      context.clearRect(0, 0, width, height);

      // バウンドする1.65秒後から、紙吹雪を降らせる。
      for (let index = 0; index < 80; index++) {
        const age = seconds - 1.65 - (index % 12) * 0.06;
        if (!reduced && age < 0) continue;

        const duration = 3.5 + (index % 7) * 0.3;
        const progress = reduced ? index / 80 : (age % duration) / duration;
        const x = ((index * 137.5) % 100) / 100 * width
          + Math.sin(progress * Math.PI * 4 + index) * 35;
        const y = progress * (height + 50) - 20;

        context.save();
        context.translate(x, y);
        context.rotate(progress * Math.PI * 5 + index);
        context.globalAlpha = 0.9;
        context.fillStyle = colors[index % colors.length];
        context.fillRect(-4, -7, 8, 14);
        context.restore();
      }

      // 花火を打ち上げ、上空で光を放射状に広げる。
      for (let burst = 0; burst < 3; burst++) {
        const phase = reduced ? 1 : (seconds - 0.95 - burst * 0.55) % 3.8;
        if (phase < 0) continue;

        const x = width * [0.18, 0.82, 0.5][burst];
        const y = height * [0.27, 0.23, 0.16][burst];
        const color = colors[burst * 2];

        context.save();
        context.strokeStyle = color;
        context.fillStyle = color;

        if (phase < 0.7) {
          const rocketY = height - (height - y) * phase / 0.7;
          context.lineWidth = 2;
          context.beginPath();
          context.moveTo(x, rocketY + 30);
          context.lineTo(x, rocketY);
          context.stroke();
        } else {
          const age = phase - 0.7;
          const radius = Math.min(width, height) * 0.28 * (1 - Math.exp(-age * 2));
          context.globalAlpha = Math.max(0, 1 - age / 1.8);
          context.shadowBlur = 8;
          context.shadowColor = color;

          for (let ray = 0; ray < 40; ray++) {
            const angle = ray / 40 * Math.PI * 2;
            const distance = radius * (0.75 + ray % 4 * 0.08);
            const sparkX = x + Math.cos(angle) * distance;
            const sparkY = y + Math.sin(angle) * distance + age * age * 35;

            context.beginPath();
            context.moveTo(sparkX, sparkY);
            context.lineTo(
              sparkX - Math.cos(angle) * 9,
              sparkY - Math.sin(angle) * 9,
            );
            context.stroke();
            context.fillRect(sparkX - 1.5, sparkY - 1.5, 3, 3);
          }
        }

        context.restore();
      }
      if (!reduced) frame = requestAnimationFrame(draw);
    };

    // サイズ変更に対応し、高解像度画面でも輪郭を保つ。
    const redraw = () => {
      cancelAnimationFrame(frame);
      draw(performance.now());
    };

    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      redraw();
    };

    resize();
    window.addEventListener("resize", resize);
    motion.addEventListener("change", redraw);

    // 閉じた後に描画やイベント処理が残らないようにする。
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", resize);
      motion.removeEventListener("change", redraw);
    };
  }, []);

  return (
    <canvas ref={canvasRef}
      className="graduation-particles" aria-hidden="true" />
  );
}