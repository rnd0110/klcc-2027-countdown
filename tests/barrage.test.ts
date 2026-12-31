import { describe, expect, it } from 'vitest';
import { SITES, volley } from '../src/scene/fireworks/barrage';

describe('city-wide barrage', () => {
  const shells = Array.from({ length: 120 }, (_, n) => volley(n, n * 977 + 1)).flat();

  it('covers the whole sky inside the agreed volume', () => {
    for (const { target: [x, y, z] } of shells) {
      expect(Math.abs(x)).toBeLessThanOrEqual(130);
      expect(y).toBeGreaterThanOrEqual(55);
      expect(y).toBeLessThanOrEqual(125);
      expect(z).toBeGreaterThanOrEqual(-180);
      expect(z).toBeLessThanOrEqual(-15);
    }
    expect(Math.min(...shells.map((s) => s.target[0]))).toBeLessThan(-110);
    expect(Math.max(...shells.map((s) => s.target[0]))).toBeGreaterThan(110);
  });

  it('uses every launch site and fires several at once', () => {
    expect(new Set(shells.map((s) => s.from)).size).toBe(SITES.length);
    expect(volley(5, 9).length).toBeGreaterThanOrEqual(7);
    expect(volley(0, 9)).toHaveLength(2);
  });
});
