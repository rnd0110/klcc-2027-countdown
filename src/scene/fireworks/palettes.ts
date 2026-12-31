import type { PaletteId, ShellType } from '../../core/types';
import type { Rng } from '../../core/rng';

export type RGB = [number, number, number];
/**
 * Linear HDR [body, deeper body]. The shader adds the white-hot birth and the cooling ember tail.
 * Bodies are the linear values of gold #FFB52E, crimson #FF2E4D, emerald #19D67C, cobalt #3D6BFF
 * and violet #A64DFF.
 */
export const PALETTES: Record<PaletteId, [RGB, RGB]> = {
  champagne: [[2.6, 1.2, 0.07], [1.7, 0.6, 0.03]],
  platinum: [[2.0, 2.2, 2.6], [0.9, 1.1, 1.8]],
  rose: [[2.7, 0.35, 0.8], [1.5, 0.08, 0.35]],
  ember: [[2.8, 0.55, 0.06], [1.2, 0.16, 0.01]],
  sapphire: [[0.13, 0.41, 2.8], [0.04, 0.14, 1.6]],
  crimson: [[2.8, 0.08, 0.21], [1.4, 0.02, 0.07]],
  emerald: [[0.03, 2.0, 0.6], [0.01, 1.0, 0.28]],
  violet: [[1.07, 0.21, 2.8], [0.45, 0.06, 1.5]],
};

const WEIGHTS: [PaletteId, number][] = [['champagne', 28], ['platinum', 12], ['ember', 8], ['rose', 10], ['sapphire', 14], ['crimson', 12], ['emerald', 9], ['violet', 7]];

export function autoPalette(r: Rng): PaletteId {
  let x = r() * 100;
  for (const [id, w] of WEIGHTS) if ((x -= w) < 0) return id;
  return 'champagne';
}

export function paletteFor(type: ShellType, r: Rng): PaletteId {
  if (type === 'kamuro' || type === 'palm') return 'champagne';
  if (type === 'strobe' || type === 'tourbillon') return 'platinum';
  return autoPalette(r);
}

export const SHELL_TYPES: readonly ShellType[] = ['peony', 'chrysanthemum', 'kamuro', 'palm', 'crossette', 'tourbillon', 'saturn', 'strobe', 'double', 'mega'];

/** Deals every shell type once, in a shuffled order, before any repeats (never twice in a row). */
export function createDeck(r: Rng): () => ShellType {
  let cards: ShellType[] = [];
  let last: ShellType | null = null;
  return () => {
    if (!cards.length) {
      cards = [...SHELL_TYPES];
      for (let i = cards.length - 1; i > 0; i--) {
        const j = Math.floor(r() * (i + 1));
        [cards[i], cards[j]] = [cards[j]!, cards[i]!];
      }
      if (cards[cards.length - 1] === last) cards.unshift(cards.pop()!);
    }
    return (last = cards.pop()!);
  };
}
