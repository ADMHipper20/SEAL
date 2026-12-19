'use client';

import React, { useEffect, useRef, useState } from 'react';

interface Bubble {
  x: number;
  y: number;
  r: number;
  vy: number;
  wobbleAmp: number;
  wobbleFreq: number;
  phase: number;
  alpha: number;
}

interface Plankton {
  x: number;
  y: number;
  r: number;
  vx: number;
  vy: number;
  phase: number;
  alpha: number;
}

interface Swimmer {
  x: number;
  y: number;
  dir: 1 | -1;
  speed: number;
  len: number;
  bodyH: number;
  tailFreq: number;
  phase: number;
  alpha: number;
  glideFreq: number;
}

export const IntroSplash: React.FC = () => {
  const [phase, setPhase] = useState<'visible' | 'fading' | 'gone'>('visible');
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const reduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const fadeDelayMs = reduced ? 700 : 2550;
    const removeDelayMs = reduced ? 1050 : 3100;

    const fadeTimer = window.setTimeout(() => setPhase('fading'), fadeDelayMs);
    const removeTimer = window.setTimeout(() => setPhase('gone'), removeDelayMs);

    return () => {
      window.clearTimeout(fadeTimer);
      window.clearTimeout(removeTimer);
    };
  }, []);

  useEffect(() => {
    if (phase === 'gone') return;
    const canvas = canvasRef.current;
    if (!canvas) return;

    const reduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let width = window.innerWidth;
    let height = window.innerHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener('resize', resize);

    // 1. Rising hydrodynamic bubbles (clustered gently around reefs & across depth)
    const bubbles: Bubble[] = Array.from({ length: 30 }, (_, i) => {
      const depth = ((i * 37) % 100) / 100;
      const r = 1.6 + depth * 5.2;
      return {
        x: ((i * 97 + 43) % 96 + 2) * 0.01 * width,
        y: height * (0.35 + ((i * 53) % 75) * 0.01),
        r,
        vy: 26 + depth * 54,
        wobbleAmp: 5 + depth * 12,
        wobbleFreq: 1.8 + (i % 5) * 0.42,
        phase: i * 1.17,
        alpha: 0.18 + depth * 0.36,
      };
    });

    // 2. Illuminated drifting marine snow / plankton particles
    const plankton: Plankton[] = Array.from({ length: 48 }, (_, i) => ({
      x: ((i * 73) % 100) * 0.01 * width,
      y: ((i * 61) % 100) * 0.01 * height,
      r: 0.7 + (i % 4) * 0.45,
      vx: 7 + (i % 5) * 3.2,
      vy: -3 + (i % 3) * 2.1,
      phase: i * 0.9,
      alpha: 0.14 + (i % 5) * 0.07,
    }));

    // 3. Living fish with multi-segment undulating spine & tail propulsion
    const swimmers: Swimmer[] = [
      { x: width * 0.14, y: height * 0.32, dir: 1, speed: 46, len: 30, bodyH: 7.5, tailFreq: 8.8, phase: 0.2, alpha: 0.42, glideFreq: 1.1 },
      { x: width * 0.09, y: height * 0.36, dir: 1, speed: 43, len: 23, bodyH: 5.8, tailFreq: 9.4, phase: 1.6, alpha: 0.32, glideFreq: 1.3 },
      { x: width * 0.18, y: height * 0.38, dir: 1, speed: 44, len: 20, bodyH: 5.0, tailFreq: 9.9, phase: 2.9, alpha: 0.26, glideFreq: 1.2 },
      { x: width * 0.84, y: height * 0.25, dir: -1, speed: 36, len: 24, bodyH: 6.0, tailFreq: 8.2, phase: 0.8, alpha: 0.30, glideFreq: 0.9 },
      { x: width * 0.89, y: height * 0.29, dir: -1, speed: 34, len: 18, bodyH: 4.5, tailFreq: 9.1, phase: 2.2, alpha: 0.22, glideFreq: 1.1 },
    ];

    const drawSwimmingFish = (f: Swimmer, t: number) => {
      const segs = 10;
      const spineX: number[] = [];
      const spineY: number[] = [];
      for (let i = 0; i <= segs; i++) {
        const u = i / segs; // 0 = nose, 1 = tail base
        const wave = Math.sin(t * f.tailFreq - u * 3.6 + f.phase) * (f.bodyH * 0.48 * Math.pow(u, 1.55));
        spineX.push(-u * f.len);
        spineY.push(wave);
      }

      ctx.save();
      ctx.translate(f.x, f.y + Math.sin(t * f.glideFreq + f.phase) * 5);
      if (f.dir === -1) ctx.scale(-1, 1);

      const grad = ctx.createLinearGradient(0, -f.bodyH, -f.len * 1.25, f.bodyH);
      grad.addColorStop(0, `rgba(186, 230, 253, ${f.alpha})`);
      grad.addColorStop(0.55, `rgba(56, 189, 248, ${f.alpha * 0.78})`);
      grad.addColorStop(1, `rgba(20, 184, 166, ${f.alpha * 0.35})`);
      ctx.fillStyle = grad;

      ctx.beginPath();
      // Upper contour from nose -> tail peduncle
      for (let i = 0; i <= segs; i++) {
        const u = i / segs;
        const thickness = f.bodyH * Math.sin(Math.pow(u, 0.68) * Math.PI) * (1 - 0.25 * u);
        const px = spineX[i];
        const py = spineY[i] - thickness;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      // Forked caudal fin flexing with the tail wave
      const tailTipSwing = Math.sin(t * f.tailFreq - 4.3 + f.phase) * (f.bodyH * 0.82);
      const pedX = spineX[segs];
      const pedY = spineY[segs];
      ctx.lineTo(pedX - f.len * 0.28, pedY + tailTipSwing - f.bodyH * 0.85);
      ctx.lineTo(pedX - f.len * 0.15, pedY + tailTipSwing * 0.65);
      ctx.lineTo(pedX - f.len * 0.28, pedY + tailTipSwing + f.bodyH * 0.85);

      // Lower contour from tail peduncle -> nose
      for (let i = segs; i >= 0; i--) {
        const u = i / segs;
        const thickness = f.bodyH * Math.sin(Math.pow(u, 0.68) * Math.PI) * (1 - 0.25 * u);
        ctx.lineTo(spineX[i], spineY[i] + thickness);
      }
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    };

    let rafId = 0;
    let prev = performance.now();
    const start = prev;

    const tick = (now: number) => {
      const dt = Math.min((now - prev) / 1000, 0.05);
      prev = now;
      const t = (now - start) / 1000;

      ctx.clearRect(0, 0, width, height);

      // A. Subtle undulating surface caustic light shafts
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      for (let k = 0; k < 4; k++) {
        const rayX = width * (0.22 + k * 0.18) + Math.sin(t * 0.7 + k * 1.4) * 28;
        const rayW = width * (0.10 + (k % 2) * 0.04);
        const g = ctx.createLinearGradient(rayX, 0, rayX - rayW * 0.4, height * 0.72);
        const pulse = 0.045 + 0.02 * Math.sin(t * 1.6 + k * 1.1);
        g.addColorStop(0, `rgba(165, 243, 252, ${pulse})`);
        g.addColorStop(0.6, `rgba(56, 189, 248, ${pulse * 0.35})`);
        g.addColorStop(1, 'rgba(56, 189, 248, 0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.moveTo(rayX - rayW * 0.4, 0);
        ctx.lineTo(rayX + rayW * 0.6, 0);
        ctx.lineTo(rayX + rayW * 0.15, height * 0.75);
        ctx.lineTo(rayX - rayW * 1.05, height * 0.75);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();

      // B. Drifting marine snow / sunlit plankton
      for (const p of plankton) {
        p.x += (p.vx + Math.sin(t * 0.9 + p.phase) * 4) * dt;
        p.y += (p.vy + Math.cos(t * 0.7 + p.phase) * 3) * dt;
        if (p.x > width + 10) p.x = -10;
        if (p.y < -10) p.y = height + 10;
        if (p.y > height + 10) p.y = -10;

        const twinkle = p.alpha * (0.65 + 0.35 * Math.sin(t * 2.4 + p.phase));
        ctx.fillStyle = `rgba(224, 242, 254, ${twinkle})`;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.fill();
      }

      // C. Undulating swimming fish schools
      for (const f of swimmers) {
        f.x += f.dir * f.speed * dt;
        if (f.dir === 1 && f.x - f.len > width + 30) f.x = -30;
        if (f.dir === -1 && f.x + f.len < -30) f.x = width + 30;
        drawSwimmingFish(f, t);
      }

      // D. Organic wobbling rising bubbles with glass rim & specular highlight
      for (const b of bubbles) {
        b.y -= b.vy * dt;
        if (b.y < -b.r * 2) {
          b.y = height + b.r * 2 + Math.random() * 40;
        }
        const bx = b.x + Math.sin(t * b.wobbleFreq + b.phase) * b.wobbleAmp;
        // Slightly squash/stretch bubble organically as it wobbles
        const rx = b.r * (1 + 0.06 * Math.sin(t * b.wobbleFreq * 2 + b.phase));
        const ry = b.r * (1 - 0.06 * Math.sin(t * b.wobbleFreq * 2 + b.phase));

        ctx.save();
        ctx.translate(bx, b.y);
        const bg = ctx.createRadialGradient(-rx * 0.32, -ry * 0.32, rx * 0.08, 0, 0, rx);
        bg.addColorStop(0, `rgba(255, 255, 255, ${Math.min(0.85, b.alpha * 1.7)})`);
        bg.addColorStop(0.35, `rgba(186, 230, 253, ${b.alpha * 0.45})`);
        bg.addColorStop(0.82, `rgba(56, 189, 248, ${b.alpha * 0.12})`);
        bg.addColorStop(1, `rgba(224, 242, 254, ${b.alpha * 0.65})`);

        ctx.fillStyle = bg;
        ctx.beginPath();
        ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
    };
  }, [phase]);

  if (phase === 'gone') return null;

  return (
    <div
      className={`plas-intro ${phase === 'fading' ? 'plas-intro--fading' : ''}`}
      role="status"
      aria-live="polite"
      aria-label="Loading PLAS — Precision Lobster Aquaculture System"
      onClick={() => setPhase('fading')}
    >
      {/* Photorealistic Living Coral Reef & Pearl Lobster Underwater Photograph with Slow Ocean Drift */}
      <img
        src="/plas_intro_sea.jpg"
        alt=""
        aria-hidden="true"
        fetchPriority="high"
        decoding="sync"
        className="plas-intro__photo"
      />

      {/* Soft depth-of-field ocean vignette for crisp typography contrast */}
      <div className="plas-intro__vignette" aria-hidden="true" />

      {/* 60fps Fluid Underwater Simulation (Caustics, Plankton, Swimming Fish, Rising Bubbles) */}
      <canvas ref={canvasRef} className="plas-intro__canvas" aria-hidden="true" />

      {/* Clean Minimalist Center Typography & Soft Thin Loading Bar */}
      <div className="plas-intro__center">
        <h1 className="plas-intro__title">P.L.A.S</h1>
        <p className="plas-intro__subtitle">Precision Lobster Aquaculture System</p>

        <div className="plas-intro__bar-track" aria-hidden="true">
          <div className="plas-intro__bar-fill" />
        </div>
      </div>
    </div>
  );
};
