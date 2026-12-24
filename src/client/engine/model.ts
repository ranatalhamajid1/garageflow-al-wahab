/**
 * The movement of a four-cylinder, four-stroke engine. Pure sums, no drawing.
 * Angles are in degrees. One full cycle is two turns of the crank: 720 degrees.
 */
export const FIRING_ORDER = [1, 3, 4, 2] as const;
export const CRANK_RADIUS = 42;
export const ROD_LENGTH = 168;

export type Stroke = 'power' | 'exhaust' | 'intake' | 'compression';
export type Fault = 'none' | 'missing' | 'overheating' | 'black-smoke' | 'blue-smoke' | 'knocking' | 'no-start';

const rad = (deg: number) => (deg * Math.PI) / 180;
const wrap = (deg: number, by: number) => ((deg % by) + by) % by;

/** Degrees since this cylinder last fired, 0 to 720. */
export function cyclePosition(cylinder: number, crank: number): number {
  const turn = FIRING_ORDER.indexOf(cylinder as (typeof FIRING_ORDER)[number]);
  return wrap(crank - turn * 180, 720);
}

export function strokeOf(position: number): Stroke {
  if (position < 180) return 'power';
  if (position < 360) return 'exhaust';
  if (position < 540) return 'intake';
  return 'compression';
}

/** How far the piston is below the top of its travel. */
export function pistonDrop(position: number): number {
  const a = rad(position);
  const lean = Math.sqrt(ROD_LENGTH ** 2 - (CRANK_RADIUS * Math.sin(a)) ** 2);
  return CRANK_RADIUS * (1 - Math.cos(a)) + ROD_LENGTH - lean;
}

/** Crank pin height measured from the centre of the crankshaft. Negative is up. */
export function pinHeight(position: number): number {
  return -CRANK_RADIUS * Math.cos(rad(position));
}

const lift = (position: number, opens: number, closes: number) => {
  const along = wrap(position - opens, 720) / (closes - opens);
  return along > 0 && along < 1 ? Math.sin(along * Math.PI) ** 1.4 : 0;
};
/** Valve opening, 0 shut to 1 fully open. Valves open a little early and shut a little late. */
export const exhaustLift = (position: number) => lift(position, 150, 372);
export const intakeLift = (position: number) => lift(position, 348, 572);

/** Which cylinder is on its power stroke now. */
export function firingNow(crank: number): number {
  return FIRING_ORDER[Math.floor(wrap(crank, 720) / 180)];
}
