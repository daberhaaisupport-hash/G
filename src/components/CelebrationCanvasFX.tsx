import { useEffect, useRef } from 'react';

export type CelebrationCanvasMode = 'ambient' | 'draw' | 'fireworks';

interface CelebrationCanvasFXProps {
  mode: CelebrationCanvasMode;
  prefersReducedMotion: boolean;
  /** Optional counter/nonce that fires a fresh fireworks + confetti burst when incremented */
  burstNonce?: number;
  className?: string;
}

interface AmbientParticle {
  kind: 'dust' | 'bubble' | 'confetti';
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  alpha: number;
  color: string;
  angle: number;
  spin: number;
  pulseOffset: number;
}

interface FireworkSpark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  life: number;
  maxLife: number;
  color: string;
  gravity: number;
  drag: number;
  shape: 'spark' | 'confetti';
  angle: number;
  spin: number;
}

const GOLD_PALETTE = [
  '#FDE68A', // Champagne gold
  '#F59E0B', // Deep gold
  '#FBBF24', // Warm amber gold
  '#FFFBEB', // Ivory sparkle
  '#60A5FA', // Royal sapphire gleam
  '#38BDF8', // Luminous blue accent
];

const CONFETTI_PALETTE = [
  '#FDE68A',
  '#F59E0B',
  '#FBBF24',
  '#FEF3C7',
  '#3B82F6',
  '#93C5FD',
  '#FFFFFF',
];

export function CelebrationCanvasFX({
  mode,
  prefersReducedMotion,
  burstNonce = 0,
  className = '',
}: CelebrationCanvasFXProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const sparksRef = useRef<FireworkSpark[]>([]);

  // Trigger multi-wave celebratory fireworks & side confetti cannons
  const spawnCelebrationBurst = (width: number, height: number) => {
    const sparks = sparksRef.current;

    // 4 radial fireworks bursts across upper/mid stage
    const centers = [
      { x: width * 0.24, y: height * 0.28 },
      { x: width * 0.76, y: height * 0.26 },
      { x: width * 0.5, y: height * 0.2 },
      { x: width * 0.38, y: height * 0.36 },
      { x: width * 0.64, y: height * 0.34 },
    ];

    for (const c of centers) {
      const count = width < 640 ? 28 : 42;
      for (let i = 0; i < count; i++) {
        const theta = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.25;
        const speed = 2.4 + Math.random() * 5.6;
        sparks.push({
          x: c.x,
          y: c.y,
          vx: Math.cos(theta) * speed,
          vy: Math.sin(theta) * speed - 0.8,
          size: 1.8 + Math.random() * 2.6,
          life: 0,
          maxLife: 55 + Math.random() * 45,
          color: GOLD_PALETTE[Math.floor(Math.random() * GOLD_PALETTE.length)],
          gravity: 0.065,
          drag: 0.972,
          shape: 'spark',
          angle: theta,
          spin: 0,
        });
      }
    }

    // Dual celebratory confetti cannons from lower left & lower right
    const confettiCount = width < 640 ? 60 : 110;
    for (let i = 0; i < confettiCount; i++) {
      const fromLeft = i % 2 === 0;
      const originX = fromLeft ? width * 0.08 : width * 0.92;
      const originY = height * 0.78;
      const spreadAngle = fromLeft
        ? -Math.PI * (0.22 + Math.random() * 0.28)
        : -Math.PI * (0.5 + Math.random() * 0.28);
      const speed = 5.5 + Math.random() * 8.5;

      sparks.push({
        x: originX,
        y: originY,
        vx: Math.cos(spreadAngle) * speed,
        vy: Math.sin(spreadAngle) * speed,
        size: 5 + Math.random() * 6,
        life: 0,
        maxLife: 110 + Math.random() * 70,
        color: CONFETTI_PALETTE[Math.floor(Math.random() * CONFETTI_PALETTE.length)],
        gravity: 0.11,
        drag: 0.985,
        shape: 'confetti',
        angle: Math.random() * Math.PI * 2,
        spin: (Math.random() - 0.5) * 0.22,
      });
    }
  };

  const isLiteGraphics =
    typeof document !== 'undefined' &&
    document.documentElement.getAttribute('data-lite-graphics') === 'true';

  useEffect(() => {
    if (isLiteGraphics) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let width = window.innerWidth;
    let height = window.innerHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);

    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();

    const isMobile = width < 640;
    const ambientCount =
      mode === 'ambient' ? (isMobile ? 18 : 34) : mode === 'draw' ? (isMobile ? 22 : 40) : isMobile ? 20 : 36;

    const particles: AmbientParticle[] = [];
    for (let i = 0; i < ambientCount; i++) {
      const r = Math.random();
      const kind: AmbientParticle['kind'] =
        mode === 'ambient'
          ? r < 0.58
            ? 'dust'
            : r < 0.82
              ? 'bubble'
              : 'confetti'
          : r < 0.72
            ? 'dust'
            : 'confetti';

      particles.push({
        kind,
        x: Math.random() * width,
        y: Math.random() * height,
        vx: (Math.random() - 0.5) * (kind === 'confetti' ? 0.85 : 0.42),
        vy:
          kind === 'confetti'
            ? 0.6 + Math.random() * 0.95
            : -(0.24 + Math.random() * (mode === 'draw' ? 0.95 : 0.55)),
        size:
          kind === 'bubble'
            ? 10 + Math.random() * 22
            : kind === 'confetti'
              ? 4 + Math.random() * 5
              : 1.3 + Math.random() * 2.4,
        alpha: kind === 'bubble' ? 0.06 + Math.random() * 0.09 : 0.35 + Math.random() * 0.5,
        color:
          kind === 'confetti'
            ? CONFETTI_PALETTE[Math.floor(Math.random() * CONFETTI_PALETTE.length)]
            : GOLD_PALETTE[Math.floor(Math.random() * GOLD_PALETTE.length)],
        angle: Math.random() * Math.PI * 2,
        spin: (Math.random() - 0.5) * 0.05,
        pulseOffset: Math.random() * Math.PI * 2,
      });
    }

    // Respect prefers-reduced-motion: draw a single crisp static festive golden frame and stop
    if (prefersReducedMotion) {
      ctx.clearRect(0, 0, width, height);
      for (const p of particles) {
        ctx.save();
        ctx.globalAlpha = p.alpha * 0.7;
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.kind === 'bubble' ? p.size * 0.65 : p.size, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
      return;
    }

    sparksRef.current = [];
    if (mode === 'fireworks' && burstNonce > 0) {
      spawnCelebrationBurst(width, height);
    }

    let rafId = 0;
    let tick = 0;
    let lastFrameTime = 0;
    let secondaryBurstDone = false;

    const frame = (now: number) => {
      rafId = window.requestAnimationFrame(frame);
      if (document.hidden) return;
      // Smooth ~30fps cap keeps site responsiveness & AI tools unaffected on all devices
      if (now - lastFrameTime < 32) return;
      lastFrameTime = now;

      tick += 1;
      ctx.clearRect(0, 0, width, height);

      // Trigger one gentle follow-up fireworks wave at ~1.4s during fireworks mode
      if (mode === 'fireworks' && burstNonce > 0 && !secondaryBurstDone && tick === 42) {
        secondaryBurstDone = true;
        spawnCelebrationBurst(width, height);
      }

      // Draw ambient golden stardust, bokeh bubbles & drifting metallic confetti
      for (const p of particles) {
        p.x += p.vx;
        p.y += p.vy;
        p.angle += p.spin;

        if (p.y < -40) {
          p.y = height + 30;
          p.x = Math.random() * width;
        } else if (p.y > height + 40) {
          p.y = -30;
          p.x = Math.random() * width;
        }
        if (p.x < -40) p.x = width + 30;
        if (p.x > width + 40) p.x = -30;

        const twinkle = 0.72 + 0.28 * Math.sin(tick * 0.03 + p.pulseOffset);

        ctx.save();
        ctx.globalAlpha = p.alpha * twinkle;

        if (p.kind === 'bubble') {
          const grad = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.size);
          grad.addColorStop(0, p.color);
          grad.addColorStop(1, 'rgba(253, 230, 138, 0)');
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
          ctx.fill();
        } else if (p.kind === 'confetti') {
          ctx.translate(p.x, p.y);
          ctx.rotate(p.angle);
          ctx.fillStyle = p.color;
          ctx.fillRect(-p.size / 2, -p.size * 0.3, p.size, p.size * 0.6);
        } else {
          ctx.fillStyle = p.color;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
          ctx.fill();
        }

        ctx.restore();
      }

      // Draw active fireworks sparks & cannon confetti
      const sparks = sparksRef.current;
      for (let i = sparks.length - 1; i >= 0; i--) {
        const s = sparks[i];
        s.life += 1;
        if (s.life >= s.maxLife) {
          sparks.splice(i, 1);
          continue;
        }

        s.vx *= s.drag;
        s.vy = s.vy * s.drag + s.gravity;
        s.x += s.vx;
        s.y += s.vy;
        s.angle += s.spin;

        const progress = s.life / s.maxLife;
        const opacity = Math.max(0, 1 - progress * progress);

        ctx.save();
        ctx.globalAlpha = opacity;
        ctx.fillStyle = s.color;

        if (s.shape === 'confetti') {
          ctx.translate(s.x, s.y);
          ctx.rotate(s.angle);
          const flutter = Math.max(0.25, Math.abs(Math.cos(s.life * 0.16)));
          ctx.fillRect(-s.size * 0.5, -s.size * 0.35 * flutter, s.size, s.size * 0.7 * flutter);
        } else {
          ctx.beginPath();
          ctx.arc(s.x, s.y, s.size * (1 - progress * 0.4), 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }

      rafId = window.requestAnimationFrame(frame);
    };

    rafId = window.requestAnimationFrame(frame);
    window.addEventListener('resize', resize, { passive: true });

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
    };
  }, [mode, prefersReducedMotion, burstNonce]);

  if (isLiteGraphics) {
    return null;
  }

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className={`pointer-events-none fixed inset-0 z-0 ${className}`}
    />
  );
}
