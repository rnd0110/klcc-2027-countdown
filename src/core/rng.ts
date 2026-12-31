export type Rng = () => number;

export function mulberry32(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const hashSeed = (...parts: number[]): number =>
  parts.reduce((h, p) => Math.imul(h ^ Math.floor(p % 4294967296), 0x01000193) >>> 0, 0x811c9dc5);

export const randomSeed = (): number => (Math.random() * 4294967296) >>> 0;
export const range = (r: Rng, a: number, b: number): number => a + (b - a) * r();
