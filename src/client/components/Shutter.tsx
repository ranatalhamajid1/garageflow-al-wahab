import { useEffect, useRef, type ReactNode } from 'react';

/** A roller shutter in front of its content. It rolls up as the section comes into view. */
export function Shutter({ children }: { children: ReactNode }) {
  const root = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = root.current;
    if (!el || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    let frame = 0; let open = 0;
    const update = () => {
      frame = 0;
      const { top } = el.getBoundingClientRect(); const h = window.innerHeight;
      const target = Math.min(1, Math.max(0, (h * 0.86 - top) / (h * 0.55)));
      if (target > open) { open = target; el.style.setProperty('--aw-open', open.toFixed(3)); }
      if (open >= 1) window.removeEventListener('scroll', ask);
    };
    const ask = () => { if (!frame) frame = requestAnimationFrame(update); };
    el.dataset.ready = 'true'; update();
    window.addEventListener('scroll', ask, { passive: true });
    return () => { cancelAnimationFrame(frame); window.removeEventListener('scroll', ask); };
  }, []);
  return (
    <section ref={root} className="aw-shutter">
      {children}
      <i className="aw-slats" aria-hidden="true" />
      <i className="aw-roll" aria-hidden="true" />
    </section>
  );
}
