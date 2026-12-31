import { describe, expect, it } from 'vitest';
import { createExposureDuck, DUCK } from '../src/scene/exposure';

const run = (d: ReturnType<typeof createExposureDuck>, seconds: number) => {
  let e = 1;
  for (let t = 0; t < seconds; t += 1 / 60) e = d.step(1 / 60);
  return e;
};

describe('exposure duck', () => {
  it('stays at 1 in a quiet sky', () => expect(run(createExposureDuck(), 1)).toBe(1));
  it('dips fast, never past the cap, and recovers', () => {
    const d = createExposureDuck();
    for (let i = 0; i < 20; i++) d.hit(true);
    const dipped = run(d, DUCK.attack * 2);
    expect(dipped).toBeLessThan(0.9);
    expect(dipped).toBeGreaterThanOrEqual(1 - DUCK.max);
    expect(run(d, 5)).toBeGreaterThan(0.99);
  });
});
