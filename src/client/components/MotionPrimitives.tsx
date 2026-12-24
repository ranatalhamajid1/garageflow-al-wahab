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

/** Header strip with kerb paint along the bottom. */
export function BoardHeader({ children, padding = 4 }: { children: ReactNode; padding?: 0 | 0.5 | 1 | 1.5 | 2 | 3 | 4 | 5 | 6 | 8 | 10 }) {
  return (
    <VStack className="gf-board-header" padding={padding} gap={1.5}>
      {children}
    </VStack>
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
