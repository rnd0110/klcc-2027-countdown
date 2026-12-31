import { describe, expect, it } from 'vitest';
import { bridgeY, sink, theta, trauma } from '../src/scene/towers/collapse';
import { CROWN, crownRadius, radiusAt, SPIRE_Y, TIERS } from '../src/scene/towers/towerGeometry';

const deg = (r: number) => (r * 180) / Math.PI;

describe('collapse timeline', () => {
  it('leans as specified', () => {
    expect(theta(0.5)).toBe(0);
    expect(deg(theta(2.5))).toBeCloseTo(2, 0);
    expect(deg(theta(4.2))).toBeCloseTo(14, -1);
    expect(deg(theta(5))).toBeCloseTo(35, -1);
    expect(theta(60)).toBe(1.25);
  });
  it('sinks', () => {
    expect(sink(1.6)).toBe(0);
    expect(sink(3.5)).toBeCloseTo(-4.5, 0);
    expect(sink(5)).toBeCloseTo(-16, -1);
  });
  it('drops the bridge before the towers move', () => {
    expect(bridgeY(0.7)).toBeLessThan(34);
    expect(theta(0.7)).toBe(0);
    expect(bridgeY(2.7)).toBeLessThan(2);
  });
  it('shakes hardest at the rubble swap', () => {
    expect(trauma(0)).toBe(0.5);
    expect(trauma(2)).toBe(0.3);
    expect(trauma(5.2)).toBe(1);
  });
});

describe('tower silhouette', () => {
  it('is five vertical tiers stepping inward up to floor 88', () => {
    expect(TIERS).toHaveLength(5);
    TIERS.forEach(([y0, y1, r0, r1], i) => {
      expect(r0).toBe(r1);
      expect(y1).toBeGreaterThan(y0);
      if (i === 0) return;
      expect(y0).toBe(TIERS[i - 1]![1]);
      expect(r0).toBeLessThan(TIERS[i - 1]![2]);
    });
    expect(radiusAt(8)).toBe(4.9);
    expect(radiusAt(64)).toBe(3.5);
  });
  it('closes with a convex dome under the spire', () => {
    expect(crownRadius(0)).toBeCloseTo(CROWN.r0);
    expect(crownRadius(1)).toBeCloseTo(CROWN.r1);
    expect(crownRadius(0.5)).toBeGreaterThan((CROWN.r0 + CROWN.r1) / 2);
    expect(CROWN.y1).toBeLessThan(SPIRE_Y);
  });
});
