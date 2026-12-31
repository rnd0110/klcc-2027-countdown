import { describe, expect, it } from 'vitest';
import { mulberry32 } from '../src/core/rng';
import { createDeck, SHELL_TYPES } from '../src/scene/fireworks/palettes';
import { buildShell } from '../src/scene/fireworks/shells';
import type { ShellSpec } from '../src/scene/types';

const spec = (type: ShellSpec['type']): ShellSpec => ({ type, palette: 'sapphire', target: [0, 80, -25], seed: 7, mega: type === 'mega', hitsTower: false });

describe('shell catalogue', () => {
  it('builds finite, deterministic stars for every type', () => {
    for (const type of SHELL_TYPES) {
      const stars = buildShell(spec(type), mulberry32(1));
      expect(stars.length, type).toBeGreaterThan(100);
      expect(stars.length, type).toBeLessThan(3000);
      for (const s of stars) expect([...s.p, ...s.v, s.delay, s.life].every(Number.isFinite), type).toBe(true);
      expect(buildShell(spec(type), mulberry32(1))).toEqual(stars);
    }
  });

  it('gives multi-stage shells a later stage', () => {
    for (const type of ['palm', 'crossette', 'strobe', 'double', 'mega'] as const) {
      expect(buildShell(spec(type), mulberry32(2)).some((s) => s.delay > 0.4), type).toBe(true);
    }
  });

  it('deals every type before repeating, never twice in a row', () => {
    const next = createDeck(mulberry32(3));
    const dealt = Array.from({ length: SHELL_TYPES.length * 4 }, next);
    for (let i = 0; i < dealt.length; i += SHELL_TYPES.length) {
      expect(new Set(dealt.slice(i, i + SHELL_TYPES.length)).size).toBe(SHELL_TYPES.length);
    }
    expect(dealt.some((t, i) => i > 0 && t === dealt[i - 1])).toBe(false);
  });
});
