import {
  useEffect,
  useRef,
  useState,
  type PointerEvent,
  type ReactNode,
} from 'react';
import { Card } from '@astryxdesign/core/Card';
import { VStack } from '@astryxdesign/core/VStack';

/**
 * 01 Liquid Cursor Reveal + 05 Object Click Momentum surface wrapper.
 * Uses RAF-throttled CSS custom properties (--gf-mx, --gf-my) and GPU transform only.
 */
export function LiquidMomentumCard({
  children,
  padding = 4,
  enableMomentum = true,
}: {
  children: ReactNode;
  padding?: 0 | 0.5 | 1 | 1.5 | 2 | 3 | 4 | 5 | 6 | 8 | 10;
  enableMomentum?: boolean;
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
      }
    };
  }, []);

  const handlePointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const el = hostRef.current;
    if (!el || e.pointerType !== 'mouse') return;
    const clientX = e.clientX;
    const clientY = e.clientY;
    if (rafRef.current !== null) return;
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = null;
      const rect = el.getBoundingClientRect();
      el.style.setProperty('--gf-mx', `${Math.round(clientX - rect.left)}px`);
      el.style.setProperty('--gf-my', `${Math.round(clientY - rect.top)}px`);
    });
  };

  return (
    <VStack
      ref={hostRef}
      className={enableMomentum ? 'gf-liquid-surface gf-momentum' : 'gf-liquid-surface'}
      style={{ display: 'block' }}
      onPointerMove={handlePointerMove}
    >
      <Card padding={padding}>{children}</Card>
    </VStack>
  );
}

/**
 * 02 Particle Assembly Canvas header strip:
 * Lightweight 60fps mechanical dot assembly (<= 34 particles), pauses when hidden or reduced-motion.
 */
export function ParticleHeaderBanner({
  children,
  padding = 4,
}: {
  children: ReactNode;
  padding?: 0 | 0.5 | 1 | 1.5 | 2 | 3 | 4 | 5 | 6 | 8 | 10;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const reduceQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    let rafId = 0;
    let width = 0;
    let height = 0;

    interface Particle {
      x: number;
      y: number;
      tx: number;
      ty: number;
      vx: number;
      vy: number;
      r: number;
      accent: boolean;
    }

    let particles: Particle[] = [];

    const resizeAndSeed = () => {
      const parent = canvas.parentElement;
      if (!parent) return;
      const rect = parent.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = Math.max(240, rect.width);
      height = Math.max(80, rect.height);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const cols = Math.max(6, Math.min(11, Math.floor(width / 72)));
      const rows = 3;
      const stepX = (width * 0.42) / cols;
      const startX = width * 0.55;
      const stepY = height / (rows + 1);

      particles = [];
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const tx = startX + c * stepX;
          const ty = (r + 1) * stepY;
          const scatter = reduceQuery.matches ? 0 : 18;
          particles.push({
            x: tx + (Math.random() - 0.5) * scatter,
            y: ty + (Math.random() - 0.5) * scatter,
            tx,
            ty,
            vx: 0,
            vy: 0,
            r: (r + c) % 5 === 0 ? 2.4 : 1.5,
            accent: (r + c) % 5 === 0,
          });
        }
      }
    };

    resizeAndSeed();

    let tick = 0;
    const drawFrame = () => {
      if (document.hidden) return;
      ctx.clearRect(0, 0, width, height);
      tick += 0.025;

      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];
        const targetY = reduceQuery.matches ? p.ty : p.ty + Math.sin(tick + i * 0.4) * 2.4;
        p.vx = (p.vx + (p.tx - p.x) * 0.06) * 0.82;
        p.vy = (p.vy + (targetY - p.y) * 0.06) * 0.82;
        p.x += p.vx;
        p.y += p.vy;

        if (i > 0 && particles[i - 1].tx > p.tx - 90) {
          ctx.beginPath();
          ctx.moveTo(p.x, p.y);
          ctx.lineTo(particles[i - 1].x, particles[i - 1].y);
          ctx.strokeStyle = 'rgba(24, 26, 31, 0.06)';
          ctx.lineWidth = 1;
          ctx.stroke();
        }

        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.fillStyle = p.accent ? 'rgba(217, 83, 30, 0.45)' : 'rgba(24, 26, 31, 0.18)';
        ctx.fill();
      }

      if (!reduceQuery.matches) {
        rafId = requestAnimationFrame(drawFrame);
      }
    };

    const handleVisibility = () => {
      if (!document.hidden && !reduceQuery.matches) {
        cancelAnimationFrame(rafId);
        rafId = requestAnimationFrame(drawFrame);
      }
    };

    window.addEventListener('resize', resizeAndSeed);
    document.addEventListener('visibilitychange', handleVisibility);
    drawFrame();

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resizeAndSeed);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, []);

  return (
    <VStack className="gf-particle-header" padding={padding}>
      <canvas ref={canvasRef} className="gf-particle-canvas" aria-hidden="true" />
      <VStack className="gf-particle-content" gap={1.5}>
        {children}
      </VStack>
    </VStack>
  );
}

/**
 * 10 Brushstroke Transition rule: crisp animated precision accent underline.
 */
export function BrushstrokeRule({ width = 180 }: { width?: number }) {
  return (
    <svg
      width={width}
      height={8}
      viewBox="0 0 180 8"
      fill="none"
      aria-hidden="true"
      style={{ display: 'block', maxWidth: '100%' }}
    >
      <path
        d="M2 5.5C44 2.5 112 2 178 4.5"
        stroke="#D9531E"
        strokeWidth="2.5"
        strokeLinecap="round"
        className="gf-brushstroke-path"
        style={{ ['--gf-stroke-len' as string]: '200' }}
      />
    </svg>
  );
}

/**
 * 07 3D Product Flip Card: smooth GPU perspective rotation between summary front and checklist back.
 */
export function FlipGuideCard({
  front,
  back,
}: {
  front: (onFlip: () => void) => ReactNode;
  back: (onFlip: () => void) => ReactNode;
}) {
  const [flipped, setFlipped] = useState(false);
  const toggle = () => setFlipped((prev) => !prev);

  return (
    <VStack className="gf-flip-scene">
      <VStack className="gf-flip-card" data-flipped={flipped ? 'true' : 'false'}>
        <VStack className="gf-flip-face gf-flip-face-front" aria-hidden={flipped}>
          <Card padding={4}>{front(toggle)}</Card>
        </VStack>
        <VStack className="gf-flip-face gf-flip-face-back" aria-hidden={!flipped}>
          <Card padding={4}>{back(toggle)}</Card>
        </VStack>
      </VStack>
    </VStack>
  );
}
