import { useEffect, useRef } from 'react';
import { drawEngine, RADIATOR_VENT, STACK_TOP, VIEW, type Scene } from './draw.js';
import { cyclePosition, FIRING_ORDER, type Fault } from './model.js';

const SMOKE: Record<Fault, string> = {
  none: '#C9D3DD', missing: '#C9D3DD', overheating: '#C9D3DD', knocking: '#C9D3DD', 'no-start': '#C9D3DD',
  'black-smoke': '#33343A', 'blue-smoke': '#5F90D2',
};
/** Turning speeds in degrees a second. Far slower than real life, so each stroke can be followed. */
const IDLE = 230;
const REV = 980;
const CRANKING = 95;

export function EngineView({ fault, revving, label }: { fault: Fault; revving: boolean; label: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const input = useRef({ fault, revving });
  const redraw = useRef<() => void>(() => {});
  input.current = { fault, revving };

  useEffect(() => {
    const el = canvas.current;
    const c = el?.getContext('2d');
    if (!el || !c) return;
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)');
    const scene: Scene = { crank: 30, heat: 0, fault: 'none', puffs: [], shake: 0, spin: 0 };
    let speed = 0; let started = 0; let last = 0; let frame = 0; let visible = true; let scale = 1;

    const size = () => {
      const w = el.clientWidth; if (!w) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      el.width = Math.round(w * dpr); el.height = Math.round(((w * (VIEW.height + 60)) / VIEW.width) * dpr);
      scale = el.width / VIEW.width; paint();
    };
    const paint = () => { c.setTransform(scale, 0, 0, scale, 0, 60 * scale); drawEngine(c, scene); };
    const puff = (x: number, y: number, colour: string, big = 1) => {
      if (scene.puffs.length > 70) return;
      scene.puffs.push({ x: x + Math.random() * 8 - 4, y, r: (9 + Math.random() * 7) * big, age: 0, life: 1.1 + Math.random() * 0.7, vx: 6 + Math.random() * 18, vy: -34 - Math.random() * 26, colour });
    };

    const step = (dt: number) => {
      const now = input.current; scene.fault = now.fault; started += dt; scene.spin += dt;
      // The starter turns it over first, then it catches.
      const cranking = started < 0.9 || now.fault === 'no-start';
      let want = cranking ? CRANKING : now.revving ? REV : IDLE;
      if (now.fault === 'no-start') want *= 0.55 + 0.45 * Math.cos((scene.crank * Math.PI) / 90);
      if (now.fault === 'missing') { const p = cyclePosition(3, scene.crank); if (p < 180) want *= 0.42; }
      speed += (want - speed) * Math.min(1, dt * (now.fault === 'missing' ? 11 : 4.5));
      const before = scene.crank; scene.crank += speed * dt;
      scene.heat += ((now.fault === 'overheating' ? 1 : 0) - scene.heat) * Math.min(1, dt * 0.9);

      // Each firing gives a push, and a puff leaves the stack when that cylinder empties.
      if (Math.floor(before / 180) !== Math.floor(scene.crank / 180)) {
        const n = FIRING_ORDER[Math.floor((((scene.crank % 720) + 720) % 720) / 180)];
        const dead = cranking || (now.fault === 'missing' && n === 3);
        scene.shake = dead ? (now.fault === 'missing' ? 7 : 1) : 1.8;
        if (now.fault === 'knocking' && (n === 2 || n === 3)) scene.shake = 6;
        if (!cranking) { const thick = now.fault === 'black-smoke' || now.fault === 'blue-smoke'; for (let i = 0; i < (thick ? 4 : 1); i += 1) puff(STACK_TOP.x, STACK_TOP.y, SMOKE[now.fault], thick ? 1.5 : 0.8); }
      }
      if (scene.heat > 0.6 && Math.random() < dt * 14) puff(RADIATOR_VENT.x + (Math.random() - 0.5) * 360, RADIATOR_VENT.y, '#FFFFFF', 1.2);
      scene.shake *= Math.exp(-dt * 13) * (Math.random() > 0.5 ? 1 : -1);
      scene.puffs = scene.puffs.filter((p) => { p.age += dt; p.x += p.vx * dt; p.y += p.vy * dt; return p.age < p.life; });
    };

    const loop = (t: number) => {
      const dt = Math.min(0.05, (t - last) / 1000 || 0.016); last = t; step(dt); paint();
      frame = visible && !document.hidden && !calm.matches ? requestAnimationFrame(loop) : 0;
    };
    const wake = () => { if (!frame && visible && !document.hidden && !calm.matches) { last = performance.now(); frame = requestAnimationFrame(loop); } };
    redraw.current = () => {
      if (!calm.matches) { wake(); return; }
      const f = input.current.fault; scene.fault = f; scene.heat = f === 'overheating' ? 1 : 0; scene.crank = f === 'missing' ? 220 : 40; scene.shake = 0;
      scene.puffs = f === 'none' ? [] : [0, 1, 2].map((i) => ({ x: STACK_TOP.x + i * 8, y: STACK_TOP.y - i * 24, r: 13, age: 0.5, life: 1.5, vx: 0, vy: 0, colour: SMOKE[f] }));
      paint();
    };

    const ro = new ResizeObserver(size); ro.observe(el);
    const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting; wake(); }); io.observe(el);
    const onCalm = () => redraw.current();
    document.addEventListener('visibilitychange', wake); calm.addEventListener('change', onCalm);
    size(); redraw.current(); void document.fonts?.ready.then(paint);
    return () => { cancelAnimationFrame(frame); ro.disconnect(); io.disconnect(); document.removeEventListener('visibilitychange', wake); calm.removeEventListener('change', onCalm); };
  }, []);

  useEffect(() => { redraw.current(); }, [fault, revving]);

  return <canvas ref={canvas} className="aw-engine" role="img" aria-label={label} />;
}
