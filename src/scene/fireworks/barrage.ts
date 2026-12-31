import type { PaletteId, ShellType, Vec3 } from '../../core/types';
import { mulberry32, range } from '../../core/rng';
import type { ShellSpec } from '../types';
import { LANDMARKS, ROOFTOPS } from '../world/Skyline';
import { paletteFor } from './palettes';

export const MAX_ROCKETS = 28;

/** Jewel tones only: the sky stays colourful however full it gets. */
const JEWELS: PaletteId[] = ['champagne', 'crimson', 'emerald', 'sapphire', 'violet', 'platinum'];
const TYPES: ShellType[] = ['peony', 'chrysanthemum', 'saturn', 'crossette', 'kamuro', 'double', 'palm', 'strobe'];

interface Site { at: Vec3; rise: [number, number]; reach: number }
const site = (at: Vec3, rise: [number, number], reach = 16): Site => ({ at, rise, reach });
/** Every launch site, ordered left to right across the city. */
export const SITES: Site[] = [
  ...ROOFTOPS.map((at) => site(at, [55, 100])),
  site(LANDMARKS.klTower.launch, [68, 112]),
  site(LANDMARKS.merdeka118.launch, [124, 125], 18),
  site(LANDMARKS.exchange106.launch, [90, 125], 20),
  // KLCC twin towers
  site([-10.4, 74, -2], [88, 118], 34),
  site([10.4, 74, -2], [88, 118], 34),
  // Lake Symphony barges
  site([-34, 0, 18], [60, 108], 14),
  site([-20, 0, 24], [55, 95], 10),
  site([20, 0, 24], [55, 95], 10),
  site([34, 0, 18], [60, 108], 14),
].sort((a, b) => a.at[0] - b.at[0]);

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));

/**
 * The `n`th volley of the city-wide barrage: mirrored pairs, alternating halves, and every sixth
 * one a line across the whole skyline.
 */
export function volley(n: number, seed: number): ShellSpec[] {
  const r = mulberry32(seed);
  const last = SITES.length - 1;
  let picks: number[];
  if (n % 6 === 5) picks = SITES.map((_, i) => i).filter((i) => i % 2 === Math.floor(n / 6) % 2);
  else if (n % 3 === 0) {
    const i = Math.floor(r() * (SITES.length / 2));
    picks = [i, last - i];
  } else {
    const half = Math.ceil(SITES.length / 2);
    const lo = n % 3 === 1 ? 0 : SITES.length - half;
    const i = Math.floor(r() * half);
    picks = [lo + i, lo + ((i + 2 + Math.floor(r() * 3)) % half), Math.floor(r() * SITES.length)];
  }
  const colour = Math.floor(r() * JEWELS.length);
  return picks.map((p, k) => {
    const s = SITES[p]!;
    const type = TYPES[Math.floor(r() * TYPES.length)]!;
    const own = paletteFor(type, r);
    return {
      type,
      // gold and silver shells keep their metal; the rest walk the jewel box
      palette: type === 'kamuro' || type === 'palm' || type === 'strobe' ? own : JEWELS[(colour + k) % JEWELS.length]!,
      from: s.at,
      target: [
        clamp(s.at[0] + range(r, -s.reach, s.reach), -130, 130),
        range(r, s.rise[0], s.rise[1]),
        clamp(s.at[2] + range(r, -10, 4), -180, -15),
      ],
      seed: (r() * 4294967296) >>> 0,
      mega: false,
      hitsTower: false,
      quiet: k > 0 || n % 2 === 1,
    };
  });
}
