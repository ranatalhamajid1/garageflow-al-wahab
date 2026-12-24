import { describe, expect, it } from 'vitest';
import { FAULTS } from '../src/client/engine/faults.js';
import { CRANK_RADIUS, cyclePosition, exhaustLift, firingNow, intakeLift, pistonDrop, strokeOf } from '../src/client/engine/model.js';

describe('engine model', () => {
  it('fires 1, 3, 4, 2, half a turn apart', () => {
    expect([0, 180, 360, 540, 720].map((a) => firingNow(a + 1))).toEqual([1, 3, 4, 2, 1]);
  });
  it('has one cylinder on each stroke at any moment', () => {
    for (let a = 5; a < 720; a += 45) expect(new Set([1, 2, 3, 4].map((n) => strokeOf(cyclePosition(n, a)))).size).toBe(4);
  });
  it('moves the pistons in pairs, 1 with 4 and 2 with 3', () => {
    for (let a = 0; a < 720; a += 30) {
      const y = (n: number) => pistonDrop(cyclePosition(n, a));
      expect(y(1)).toBeCloseTo(y(4)); expect(y(2)).toBeCloseTo(y(3));
    }
    expect(pistonDrop(0)).toBeCloseTo(0); expect(pistonDrop(180)).toBeCloseTo(CRANK_RADIUS * 2);
  });
  it('keeps both valves shut while the mixture is squeezed and burns', () => {
    for (let p = 580; p < 720 + 145; p += 5) { expect(intakeLift(p % 720)).toBe(0); expect(exhaustLift(p % 720)).toBe(0); }
    expect(intakeLift(450)).toBeGreaterThan(0.8); expect(exhaustLift(270)).toBeGreaterThan(0.8);
  });
  it('describes every fault fully', () => {
    expect(new Set(FAULTS.map((f) => f.id)).size).toBe(6);
    for (const f of FAULTS) for (const text of [f.label, f.urdu, f.seen, f.causes, f.drive, f.complaint]) expect(text.length).toBeGreaterThan(5);
  });
});
