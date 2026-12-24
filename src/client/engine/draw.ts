import { cyclePosition, exhaustLift, firingNow, intakeLift, pinHeight, pistonDrop, strokeOf, type Fault } from './model.js';

/** Painted like the cutaway engines in training schools: cut metal in red, water in blue, oil in amber. */
export const VIEW = { width: 720, height: 600 };
const C = {
  casting: '#5B7596', castingDark: '#3E5573', castingLight: '#8299B5', cut: '#D3221F', cutDark: '#A51815',
  bore: '#F3F7FA', steel: '#C3CEDA', steelDark: '#7F8FA2', steelLight: '#EDF2F6', piston: '#DDE4EB', ring: '#51637A',
  crank: '#93A3B5', crankBack: '#6F8096', ink: '#0C1E38', oil: '#E09A1B', yellow: '#FFC91F', white: '#FFFFFF',
};
const X = [150, 272, 394, 516];
const BORE = 84;
const TOP = 206;
const CRANK_Y = 432;
const CAM_Y = 92;

export interface Puff { x: number; y: number; r: number; age: number; life: number; vx: number; vy: number; colour: string }
export interface Scene { crank: number; heat: number; fault: Fault; puffs: Puff[]; shake: number; spin: number }

type Ctx = CanvasRenderingContext2D;
const box = (c: Ctx, x: number, y: number, w: number, h: number, r: number | number[], fill: string | CanvasGradient, stroke = C.ink, width = 2.5) => {
  c.beginPath(); c.roundRect(x, y, w, h, r); c.fillStyle = fill; c.fill();
  if (width) { c.strokeStyle = stroke; c.lineWidth = width; c.stroke(); }
};
const mix = (a: number[], b: number[], t: number) => `rgb(${a.map((v, i) => Math.round(v + (b[i] - v) * t)).join(' ')})`;
const shine = (c: Ctx, x: number, w: number, dark: string, light: string) => {
  const g = c.createLinearGradient(x, 0, x + w, 0);
  g.addColorStop(0, dark); g.addColorStop(0.32, light); g.addColorStop(0.55, light); g.addColorStop(1, dark);
  return g;
};
const shineDown = (c: Ctx, y: number, h: number, dark: string, light: string) => {
  const g = c.createLinearGradient(0, y, 0, y + h);
  g.addColorStop(0, dark); g.addColorStop(0.35, light); g.addColorStop(1, dark);
  return g;
};

function castings(c: Ctx, s: Scene) {
  // exhaust stack behind the head
  c.lineJoin = 'round'; c.lineCap = 'butt';
  for (const [w, col] of [[30, C.ink], [25, C.steelDark], [10, C.steel]] as const) {
    c.beginPath(); c.moveTo(560, 158); c.lineTo(634, 158); c.quadraticCurveTo(664, 158, 664, 128); c.lineTo(664, 62);
    c.strokeStyle = col; c.lineWidth = w; c.stroke();
  }
  box(c, 645, 52, 38, 14, 3, C.steel);
  // flywheel, seen edge on
  box(c, 590, CRANK_Y - 78, 34, 156, 5, shineDown(c, CRANK_Y - 78, 156, C.crankBack, C.steelLight));
  c.save(); c.beginPath(); c.rect(592, CRANK_Y - 76, 30, 152); c.clip(); c.strokeStyle = C.ring; c.lineWidth = 2;
  for (let i = 0; i < 40; i += 1) {
    const a = ((i * 9 + s.crank) % 360) * (Math.PI / 180);
    if (Math.cos(a) < 0) continue;
    const y = CRANK_Y + Math.sin(a) * 78; c.beginPath(); c.moveTo(606, y); c.lineTo(622, y); c.stroke();
  }
  c.restore();
  // head and valve cover
  box(c, 84, 44, 500, 34, [16, 16, 0, 0], C.casting);
  c.fillStyle = C.castingLight; c.fillRect(104, 51, 460, 5);
  box(c, 84, 78, 500, 118, 0, C.casting);
  box(c, 92, 74, 484, 40, 0, C.bore, C.ink, 2);
  // block
  box(c, 84, 200, 500, 168, 0, C.casting);
  // crankcase and sump
  c.beginPath(); c.moveTo(72, 368); c.lineTo(596, 368); c.lineTo(596, 496); c.lineTo(556, 540); c.lineTo(116, 540); c.lineTo(72, 496); c.closePath();
  c.fillStyle = C.castingDark; c.fill(); c.strokeStyle = C.ink; c.lineWidth = 2.5; c.stroke();
  c.beginPath(); c.moveTo(84, 370); c.lineTo(584, 370); c.lineTo(584, 492); c.lineTo(550, 530); c.lineTo(122, 530); c.lineTo(84, 492); c.closePath();
  c.fillStyle = '#DCE4EC'; c.fill();
  c.save(); c.clip();
  const low = s.fault === 'knocking' ? 14 : 0;
  c.beginPath(); c.moveTo(60, 540);
  for (let x = 60; x <= 610; x += 10) c.lineTo(x, 502 + low + Math.sin(x / 26 + s.spin * 3) * 2);
  c.lineTo(610, 540); c.closePath(); c.fillStyle = C.oil; c.fill();
  c.restore();
  // gasket, painted red like every cut face
  c.fillStyle = C.cut; c.fillRect(84, 195, 500, 6);
}

function jackets(c: Ctx, s: Scene) {
  const water = mix([88, 178, 232], [226, 70, 40], s.heat);
  for (let i = 0; i < 5; i += 1) {
    const x = i === 0 ? 90 : X[i - 1] + BORE / 2 + 9;
    const w = i === 4 ? 584 - 6 - x : (i === 0 ? X[0] - BORE / 2 - 9 : X[i] - BORE / 2 - 9) - x;
    if (w < 6) continue;
    box(c, x, 210, w, 118, 8, water, C.cutDark, 3);
    c.fillStyle = 'rgb(255 255 255 / .55)';
    const n = s.heat > 0.4 ? 5 : 2;
    for (let k = 0; k < n; k += 1) {
      const up = (s.spin * (0.12 + s.heat * 0.5) + k / n + i * 0.27) % 1;
      c.beginPath(); c.arc(x + w * (0.3 + 0.4 * ((k * 0.618 + i * 0.3) % 1)), 322 - up * 104, 1.6 + s.heat * 2.2, 0, 7); c.fill();
    }
  }
}

function valve(c: Ctx, x: number, open: number, hot: boolean) {
  const y = open * 13;
  // spring
  c.strokeStyle = C.steelDark; c.lineWidth = 2.5; c.beginPath();
  for (let i = 0; i <= 5; i += 1) { const sy = 122 + y + (i * (30 - y)) / 5; c.lineTo(x + (i % 2 ? 9 : -9), sy); }
  c.stroke();
  box(c, x - 11, 114 + y, 22, 7, 2, C.steelLight, C.ink, 1.8);
  c.strokeStyle = C.ink; c.lineWidth = 6; c.beginPath(); c.moveTo(x, 120 + y); c.lineTo(x, 194 + y); c.stroke();
  c.strokeStyle = C.steelLight; c.lineWidth = 3; c.stroke();
  c.beginPath(); c.moveTo(x - 4, 188 + y); c.quadraticCurveTo(x - 5, 198 + y, x - 15, 201 + y); c.lineTo(x + 15, 201 + y); c.quadraticCurveTo(x + 5, 198 + y, x + 4, 188 + y); c.closePath();
  c.fillStyle = hot ? '#F2A07A' : C.steelLight; c.fill(); c.strokeStyle = C.ink; c.lineWidth = 1.8; c.stroke();
}

function cylinder(c: Ctx, s: Scene, i: number) {
  const n = i + 1; const x = X[i]; const p = cyclePosition(n, s.crank); const stroke = strokeOf(p);
  const crown = TOP + pistonDrop(p); const left = x - BORE / 2;
  const dead = s.fault === 'no-start' || (s.fault === 'missing' && n === 3);
  // bore
  c.fillStyle = C.cut; c.fillRect(left - 8, 200, BORE + 16, 168);
  c.fillStyle = C.bore; c.fillRect(left, 196, BORE, 176);
  // ports
  const port = (dir: number, open: number, colour: string) => {
    c.beginPath(); c.moveTo(x + dir * 12, 194); c.quadraticCurveTo(x + dir * 14, 164, x + dir * 50, 158); c.lineTo(x + dir * 50, 178); c.quadraticCurveTo(x + dir * 34, 180, x + dir * 32, 194); c.closePath();
    c.fillStyle = C.bore; c.fill(); c.globalAlpha = open; c.fillStyle = colour; c.fill(); c.globalAlpha = 1; c.strokeStyle = C.cut; c.lineWidth = 3; c.stroke();
  };
  const smoke = s.fault === 'black-smoke' ? '#3A3A3F' : s.fault === 'blue-smoke' ? '#6E9BD6' : dead ? '#9FD9C0' : '#B9C2CC';
  port(-1, intakeLift(p), '#9FD9C0'); port(1, exhaustLift(p), smoke);

  // what is inside the cylinder
  const room = crown - 197;
  if (stroke === 'intake' || stroke === 'compression') {
    const squeeze = stroke === 'compression' ? (p - 540) / 180 : 0;
    c.fillStyle = s.fault === 'black-smoke' ? `rgb(120 176 90 / ${0.35 + squeeze * 0.45})` : `rgb(110 200 165 / ${0.22 + squeeze * 0.4})`;
    c.fillRect(left, 197, BORE, room);
  } else if (stroke === 'exhaust') {
    c.fillStyle = smoke; c.globalAlpha = s.fault === 'none' ? 0.35 : 0.6; c.fillRect(left, 197, BORE, room); c.globalAlpha = 1;
  } else if (dead) {
    c.fillStyle = 'rgb(110 200 165 / .32)'; c.fillRect(left, 197, BORE, room);
  } else {
    const t = p / 180; const fade = 1 - t;
    const g = c.createRadialGradient(x, 204, 2, x, 204, 30 + 95 * Math.min(1, t * 2.4));
    const rich = s.fault === 'black-smoke';
    g.addColorStop(0, `rgb(255 252 226 / ${Math.min(1, fade * 1.8)})`); g.addColorStop(0.3, `rgb(255 205 60 / ${fade})`);
    g.addColorStop(0.75, rich ? `rgb(160 60 20 / ${fade})` : `rgb(240 96 30 / ${fade * 0.85})`); g.addColorStop(1, rich ? 'rgb(60 40 35 / .45)' : 'rgb(240 96 30 / .08)');
    c.fillStyle = g; c.fillRect(left, 197, BORE, room);
  }
  // oil creeping past the rings
  if (s.fault === 'blue-smoke') {
    c.fillStyle = C.oil;
    for (let k = 0; k < 4; k += 1) { const y = crown - 4 - ((s.spin * 0.6 + k * 0.29) % 1) * Math.max(6, room * 0.6); c.beginPath(); c.ellipse(k % 2 ? left + 5 : left + BORE - 5, Math.max(200, y), 3.4, 6, 0, 0, 7); c.fill(); }
  }

  // rod, then piston
  const loose = s.fault === 'knocking' && n === 2;
  const pin = CRANK_Y + pinHeight(p); const wrist = crown + 30;
  const end = pin + (loose ? (p % 360 < 40 || p % 360 > 320 ? 7 : -3) : 0);
  c.beginPath(); c.moveTo(x - 8, wrist); c.lineTo(x - 13, end - 16); c.lineTo(x + 13, end - 16); c.lineTo(x + 8, wrist); c.closePath();
  c.fillStyle = shine(c, x - 13, 26, C.steelDark, C.steelLight); c.fill(); c.strokeStyle = C.ink; c.lineWidth = 2.2; c.stroke();
  box(c, x - 19, end - 18, 38, 36, 6, loose ? shine(c, x - 19, 38, '#C9463A', '#F4A79C') : shine(c, x - 19, 38, C.steelDark, C.steelLight));
  c.strokeStyle = C.ink; c.lineWidth = 1.6; c.beginPath(); c.moveTo(x - 19, end); c.lineTo(x + 19, end); c.stroke();
  box(c, left + 2, crown, BORE - 4, 62, [5, 5, 3, 3], shine(c, left, BORE, '#A9B7C6', C.white));
  c.fillStyle = C.ring; for (const y of [8, 15, 22]) c.fillRect(left + 1, crown + y, BORE - 2, 3.4);
  c.beginPath(); c.arc(x, wrist + 8, 8, 0, 7); c.fillStyle = C.steelDark; c.fill(); c.strokeStyle = C.ink; c.lineWidth = 2; c.stroke();

  // valves, spark plug, camshaft lobes
  valve(c, x - 22, intakeLift(p), false); valve(c, x + 22, exhaustLift(p), stroke === 'exhaust' && !dead);
  const faulty = s.fault === 'missing' && n === 3;
  box(c, x - 5, 150, 10, 44, 2, C.white, C.ink, 1.8); box(c, x - 7, 176, 14, 12, 2, C.steel, C.ink, 1.8);
  box(c, x - 8, 104, 16, 48, 4, faulty ? C.cut : C.yellow, C.ink, 2);
  if (!dead && (p < 22 || p > 700)) {
    c.strokeStyle = '#FFF6B8'; c.lineWidth = 3; c.beginPath(); c.moveTo(x - 6, 197); c.lineTo(x - 1, 203); c.lineTo(x + 2, 198); c.lineTo(x + 7, 205); c.stroke();
  }
  for (const [dx, l] of [[-22, intakeLift(p)], [22, exhaustLift(p)]]) box(c, x + dx - 9, CAM_Y - 13, 18, 27 + l * 12, [4, 4, 9, 9], shine(c, x + dx - 9, 18, C.steelDark, C.steelLight), C.ink, 2);
}

function crankshaft(c: Ctx, s: Scene) {
  // main bearings
  const mains = [92, 211, 333, 455, 576];
  for (const m of mains) box(c, m - 13, CRANK_Y - 16, 26, 32, 3, shineDown(c, CRANK_Y - 16, 32, C.crankBack, C.steelLight), C.ink, 2);
  X.forEach((x, i) => {
    const p = cyclePosition(i + 1, s.crank); const pin = CRANK_Y + pinHeight(p); const near = Math.sin((p * Math.PI) / 180) > 0;
    const up = Math.min(CRANK_Y, pin) - 17; const down = Math.max(CRANK_Y, pin) + 17;
    const weight = pin < CRANK_Y ? 26 : -26;
    for (const side of [-1, 1]) {
      const wx = x + side * 33 - 9;
      box(c, wx, Math.min(up, up + weight), 18, down - up + Math.abs(weight), 7, near ? C.crank : C.crankBack, C.ink, 2.2);
    }
    box(c, x - 25, pin - 9, 50, 18, 3, shineDown(c, pin - 9, 18, C.crankBack, C.steelLight), C.ink, 1.8);
  });
}

function timingChain(c: Ctx, s: Scene) {
  box(c, 50, 70, 30, 396, 8, C.bore);
  c.save(); c.beginPath(); c.rect(56, 74, 18, 388); c.clip();
  const move = (s.crank * 0.36) % 14;
  for (let y = 60; y < 470; y += 14) box(c, 58, y + move, 14, 9, 4, C.steelDark, C.ink, 1.4);
  c.restore();
  box(c, 46, CAM_Y - 28, 14, 56, 3, C.steel); box(c, 46, CRANK_Y - 15, 14, 30, 3, C.steel);
  // front pulley
  box(c, 22, CRANK_Y - 34, 24, 68, 4, shineDown(c, CRANK_Y - 34, 68, C.castingDark, C.castingLight));
  c.strokeStyle = C.ink; c.lineWidth = 2; for (const x of [28, 34, 40]) { c.beginPath(); c.moveTo(x, CRANK_Y - 34); c.lineTo(x, CRANK_Y + 34); c.stroke(); }
}

function numbers(c: Ctx, s: Scene) {
  c.textAlign = 'center'; c.textBaseline = 'middle'; c.font = '700 21px "Barlow Condensed", sans-serif';
  X.forEach((x, i) => {
    const dead = s.fault === 'no-start' || (s.fault === 'missing' && i === 2);
    const fires = firingNow(s.crank) === i + 1 && !dead;
    c.beginPath(); c.arc(x, 24, 15, 0, 7); c.fillStyle = fires ? C.yellow : dead && s.fault === 'missing' ? C.cut : C.white; c.fill(); c.strokeStyle = C.ink; c.lineWidth = 2.5; c.stroke();
    c.fillStyle = dead && s.fault === 'missing' ? C.white : C.ink; c.fillText(String(i + 1), x, 25);
  });
}

function callout(c: Ctx, s: Scene) {
  const at: Partial<Record<Fault, [number, number, number]>> = { missing: [394, 150, 52], knocking: [272, 432, 66] };
  const spot = at[s.fault]; if (!spot) return;
  c.strokeStyle = C.ink; c.lineWidth = 9; c.beginPath(); c.arc(spot[0], spot[1], spot[2], 0, 7); c.stroke();
  c.strokeStyle = C.yellow; c.lineWidth = 5; c.stroke();
}

export function drawEngine(c: Ctx, s: Scene) {
  c.clearRect(0, -60, VIEW.width, VIEW.height + 60);
  for (const p of s.puffs) {
    const t = p.age / p.life; c.globalAlpha = Math.min(1, t * 6) * (1 - t) * 0.75; c.fillStyle = p.colour;
    c.beginPath(); c.arc(p.x, p.y, p.r * (0.5 + t * 1.6), 0, 7); c.fill();
  }
  c.globalAlpha = 1;
  // stand
  box(c, 60, 556, 548, 26, 3, C.yellow); c.save(); c.beginPath(); c.rect(61, 557, 546, 24); c.clip(); c.fillStyle = C.ink;
  for (let x = 40; x < 640; x += 52) { c.beginPath(); c.moveTo(x, 582); c.lineTo(x + 26, 582); c.lineTo(x + 50, 556); c.lineTo(x + 24, 556); c.closePath(); c.fill(); }
  c.restore();
  box(c, 150, 538, 26, 20, 0, C.castingDark); box(c, 492, 538, 26, 20, 0, C.castingDark);
  c.save(); c.translate(0, s.shake);
  castings(c, s); jackets(c, s); timingChain(c, s);
  box(c, 80, CAM_Y - 6, 494, 12, 3, shineDown(c, CAM_Y - 6, 12, C.steelDark, C.steelLight), C.ink, 1.8);
  crankshaft(c, s); X.forEach((_, i) => cylinder(c, s, i));
  numbers(c, s); callout(c, s);
  c.restore();
}

export const STACK_TOP = { x: 664, y: 48 };
export const RADIATOR_VENT = { x: 330, y: 40 };
