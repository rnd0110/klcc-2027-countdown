import type { Vec3 } from '../../core/types';
import type { Star } from './shells';
import { PALETTES, type RGB } from './palettes';

type P = [number, number];
/** Digit strokes on a 10 × 16 grid. */
const STROKES: Record<string, P[][]> = {
  '2': [[[0, 12], [1, 15], [4, 16], [7, 16], [10, 13], [9, 10], [0, 0], [10, 0]]],
  '0': [[[3, 0], [0, 3], [0, 13], [3, 16], [7, 16], [10, 13], [10, 3], [7, 0], [3, 0]]],
  '7': [[[0, 16], [10, 16], [3, 0]]],
  '8': [[[3, 8], [1, 10], [1, 14], [3, 16], [7, 16], [9, 14], [9, 10], [7, 8], [3, 8], [0, 6], [0, 2], [3, 0], [7, 0], [10, 2], [10, 6], [7, 8]]],
};

/** `count` points spread evenly along the strokes of one digit. */
function sample(digit: string, count: number): P[] {
  const segs: [P, P, number][] = [];
  for (const line of STROKES[digit]!) {
    for (let i = 1; i < line.length; i++) {
      const a = line[i - 1]!;
      const b = line[i]!;
      segs.push([a, b, Math.hypot(b[0] - a[0], b[1] - a[1])]);
    }
  }
  const total = segs.reduce((s, x) => s + x[2], 0);
  return Array.from({ length: count }, (_, i) => {
    let d = (total * i) / count;
    let s = 0;
    while (s < segs.length - 1 && d > segs[s]![2]) d -= segs[s++]![2];
    const [a, b, len] = segs[s]!;
    const f = len ? d / len : 0;
    return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f] as P;
  });
}

export const PER_DIGIT = 90;

/** World positions of each digit of `text`, centred on `centre` and `width` units wide. */
export function digitPoints(text: string, centre: Vec3, width: number): Vec3[][] {
  const unit = width / (text.length * 10 + (text.length - 1) * 4);
  const x0 = centre[0] - width / 2;
  return [...text].map((ch, n) => sample(ch, PER_DIGIT).map(([x, y]) =>
    [x0 + (n * 14 + x) * unit, centre[1] + (y - 8) * unit, centre[2]] as Vec3));
}

const DRAG = 2.6;
const [gold] = PALETTES.champagne;
const [white] = PALETTES.platinum;

const star = (p: Vec3, v: Vec3, o: Partial<Star> & { a?: RGB; b?: RGB }): Star => ({
  p, v, delay: 0, life: 1.8, k: 1, g: 0, a: gold, b: gold, size: 2.4, trail: 0, strobe: 0, seed: Math.random(), ...o,
});

/** Sparks leave `from` and coast to a stop on their points. */
export const flyIn = (from: Vec3, points: Vec3[]): Star[] => points.map((to) => star(
  from,
  [(to[0] - from[0]) * DRAG, (to[1] - from[1]) * DRAG, (to[2] - from[2]) * DRAG],
  { k: DRAG, life: 2.2, trail: 0.18, delay: Math.random() * 0.2 },
));

const jitter = (n: number) => (Math.random() - 0.5) * n;

/** Stars fade from birth, so a held shape is re-lit about once a second. */
export const relight = (points: Vec3[]): Star[] => points.map((p) => star(
  p, [jitter(0.7), jitter(0.7), jitter(0.7)],
  { a: gold, b: gold, size: 1.9, strobe: Math.random() < 0.08 ? 1 : 0, delay: Math.random() * 0.15 },
));

/** The shape lets go and pours down as gold rain. */
export const melt = (points: Vec3[]): Star[] => points.map((p) => star(
  p, [jitter(5), jitter(4) + 1, jitter(4)],
  { g: 11, k: 0.9, life: 2.6 + Math.random(), trail: 0.55, delay: Math.random() * 0.5 },
));

/** A burst that lands as the given shape. */
export const burstInto = (centre: Vec3, points: Vec3[]): Star[] => flyIn(centre, points).map((s) => ({ ...s, delay: 0, a: white, size: 2.6 }));
