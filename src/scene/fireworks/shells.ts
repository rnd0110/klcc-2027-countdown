import type { PaletteId, Vec3 } from '../../core/types';
import { range, type Rng } from '../../core/rng';
import type { ShellSpec } from '../types';
import { PALETTES, type RGB } from './palettes';

export interface Star {
  p: Vec3; v: Vec3; delay: number; life: number; k: number; g: number;
  a: RGB; b: RGB; size: number; trail: number; strobe: number; seed: number;
}

const sphere = (r: Rng): Vec3 => {
  const u = r() * 2 - 1;
  const a = r() * Math.PI * 2;
  const q = Math.sqrt(1 - u * u);
  return [q * Math.cos(a), u, q * Math.sin(a)];
};
const scale = (v: Vec3, s: number): Vec3 => [v[0] * s, v[1] * s, v[2] * s];
/** The contrasting metal salt used for pistils, tips and second stages. */
const SECOND: Record<PaletteId, PaletteId> = {
  champagne: 'crimson', platinum: 'sapphire', rose: 'champagne', ember: 'emerald', sapphire: 'champagne', crimson: 'champagne', emerald: 'rose', violet: 'champagne',
};

/** Same closed-form drag and gravity as the shader, so later stages start exactly on their parent. */
export function positionAt(p: Vec3, v: Vec3, k: number, g: number, t: number): Vec3 {
  const vt = -g / k;
  const d = (1 - Math.exp(-k * t)) / k;
  return [p[0] + v[0] * d, p[1] + (v[1] - vt) * d + vt * t, p[2] + v[2] * d];
}
const velocityAt = (v: Vec3, k: number, g: number, t: number): Vec3 => {
  const vt = -g / k;
  const e = Math.exp(-k * t);
  return [v[0] * e, vt + (v[1] - vt) * e, v[2] * e];
};

/** Builds every star of a burst, all of its stages included. Deterministic for a given spec. */
export function buildShell(s: ShellSpec, r: Rng): Star[] {
  const out: Star[] = [];
  const at = s.target;
  const m = s.mega && s.type !== 'mega' ? 1.5 : 1;
  const [a, b] = PALETTES[s.palette];
  const [c, d] = PALETTES[SECOND[s.palette]];
  const [gold, goldCool] = PALETTES.champagne;
  const [, ember] = PALETTES.ember;
  const [silver, silverCool] = PALETTES.platinum;
  const star = (v: Vec3, o: Partial<Star> & Pick<Star, 'life' | 'k' | 'g' | 'trail'>) => {
    const made: Star = { p: at, v, delay: 0, a, b, size: 1.7, strobe: 0, seed: r(), ...o };
    out.push(made);
    return made;
  };
  const n = (base: number) => Math.round(base * m);
  /** ±30% burn time, so a shell dies raggedly. Never for a star that a later stage hangs off. */
  const vary = () => range(r, 0.7, 1.3);
  /** Where a star will be `t` seconds after its own ignition. */
  const where = (x: Star, t: number) => positionAt(x.p, x.v, x.k, x.g, t);
  /** A comet that travels, then breaks again into a small burst of its own. */
  const crossette = (from: Vec3, delay: number, speed: number, head: RGB, sparks: number, main: RGB, cool: RGB, size = 1) => {
    const split = range(r, 0.45, 0.7);
    const comet = star(scale(sphere(r), speed), { p: from, delay, life: split, k: 1.4, g: 4, trail: 0.3, size: 2.8 * size, a: head, b: head });
    const p = where(comet, split);
    for (let i = 0; i < sparks; i++) {
      // the classic cross: four arms, lightly jittered
      const q = (i % 4) * (Math.PI / 2) + comet.seed * 6 + range(r, -0.09, 0.09);
      const v = range(r, 12, 34);
      star([Math.cos(q) * v, Math.sin(q) * v, range(r, -4, 4)], { p, delay: delay + split, life: 1.15 * vary(), k: 2, g: 5, trail: 0.24, size: 1.3 * size, a: main, b: cool });
    }
  };

  switch (s.type) {
    case 'peony': {
      // fast, clean, colour-shifting tips
      for (let i = 0; i < n(380); i++) star(scale(sphere(r), 64 * range(r, 0.97, 1.03)), { life: 2.5 * vary(), k: 1.7, g: 4, trail: 0.13, size: 2.2, a, b: c });
      break;
    }
    case 'chrysanthemum': {
      for (let i = 0; i < n(420); i++) star(scale(sphere(r), 58 * range(r, 0.96, 1.04)), { life: 3.3 * vary(), k: 1.5, g: 5, trail: 0.55, size: 1.8 });
      for (let i = 0; i < n(130); i++) star(scale(sphere(r), 23), { life: 2.6 * vary(), k: 1.5, g: 4, trail: 0.12, size: 1.9, a: c, b: d });
      break;
    }
    case 'kamuro': {
      for (let i = 0; i < n(400); i++) star(scale(sphere(r), range(r, 30, 52)), { life: 5.2 * vary(), k: 1.15, g: 8.5, trail: 1.7, size: 1.35, a: gold, b: ember });
      break;
    }
    case 'palm': {
      const fronds = 6 + Math.floor(r() * 4);
      const turn = r() * 6.28;
      for (let f = 0; f < fronds; f++) {
        const q = turn + (f / fronds) * Math.PI * 2;
        const lift = range(r, 0.25, 0.75);
        const dir: Vec3 = [Math.cos(q) * (1 - lift * 0.4), lift, Math.sin(q) * (1 - lift * 0.4)];
        let tip: Star | null = null;
        for (let i = 0; i < n(30); i++) {
          const speed = 26 + (32 * i) / n(30);
          const v: Vec3 = [dir[0] * speed + range(r, -1.2, 1.2), dir[1] * speed + range(r, -1.2, 1.2), dir[2] * speed + range(r, -1.2, 1.2)];
          tip = star(v, { life: range(r, 3.2, 3.9), k: 1.3, g: 9, trail: 1.15, size: 1.6, a: [gold[0] * 0.7, gold[1] * 0.7, gold[2] * 0.7], b: ember });
        }
        const when = range(r, 1.6, 2.1);
        const p = where(tip!, when);
        for (let i = 0; i < n(16); i++) star(scale(sphere(r), range(r, 5, 17)), { p, delay: when + r() * 0.3, life: range(r, 0.35, 0.8), k: 2.2, g: 7, trail: 0.05, size: 1.4, strobe: 1, a: silver, b: gold });
      }
      break;
    }
    case 'crossette': {
      const count = 8 + Math.floor(r() * 5);
      for (let i = 0; i < n(count); i++) crossette(at, 0, range(r, 44, 58), gold, 26, a, b);
      break;
    }
    case 'tourbillon': {
      // corkscrewing silver-titanium spinners, then a scatter of darting sparks
      for (let i = 0; i < n(64); i++) star(scale(sphere(r), range(r, 24, 56)), { life: range(r, 2.4, 3.4), k: 1.4, g: 4, trail: 0.55, size: 2.2, strobe: -range(r, 1.8, 4.2), a: silver, b: silverCool });
      for (let i = 0; i < n(120); i++) star(scale(sphere(r), range(r, 8, 34)), { delay: range(r, 0.2, 1.1), life: range(r, 0.5, 1.2), k: 2, g: 5, trail: 0.2, size: 1, strobe: -range(r, 0.6, 1.6), a: silver, b: a });
      break;
    }
    case 'saturn': {
      const tilt = range(r, 0.35, 0.75) * (r() < 0.5 ? -1 : 1);
      const roll = range(r, -0.6, 0.6);
      for (const [count, speed, col, cool] of [[n(140), 66, a, b], [n(110), 52, c, d]] as const) {
        for (let i = 0; i < count; i++) {
          const q = (i / count) * Math.PI * 2;
          const x = Math.cos(q) * speed;
          const z = Math.sin(q) * speed;
          const y = z * Math.sin(tilt);
          star([x * Math.cos(roll) - y * Math.sin(roll), x * Math.sin(roll) + y * Math.cos(roll), z * Math.cos(tilt)], { life: 2.9 * vary(), k: 1.6, g: 3, trail: 0.2, size: 1.5, a: col, b: cool });
        }
      }
      for (let i = 0; i < n(150); i++) star(scale(sphere(r), range(r, 10, 20)), { life: 2.7 * vary(), k: 1.6, g: 3, trail: 0.18, size: 1.8, a: gold, b: goldCool });
      break;
    }
    case 'strobe': {
      const cloud: Star[] = [];
      for (let i = 0; i < n(260); i++) cloud.push(star(scale(sphere(r), range(r, 20, 52)), { life: range(r, 3.2, 4.2), k: 1.3, g: 4, trail: 0.06, strobe: 1, size: 2.1, a: silver, b: gold }));
      // dragon eggs: the cloud erupts into hundreds of tiny reports
      for (let i = 0; i < n(90); i++) {
        const when = range(r, 1.9, 3);
        const p = where(cloud[Math.floor(r() * cloud.length)]!, when);
        for (let j = 0; j < 7; j++) star(scale(sphere(r), range(r, 7, 16)), { p, delay: when, life: range(r, 0.18, 0.45), k: 3, g: 6, trail: 0.05, size: 1.1, a: gold, b: silver });
      }
      break;
    }
    case 'double': {
      const change = 1.25;
      const k = 1.4;
      const g = 4;
      for (let i = 0; i < n(300); i++) {
        const v = scale(sphere(r), 48 * range(r, 0.97, 1.03));
        const first = star(v, { life: change + 0.06, k, g, trail: 0.22, size: 1.9, a: gold, b: gold });
        // the second composition ignites on the same path with the same momentum
        star(velocityAt(v, k, g, change), { p: where(first, change), delay: change, life: range(r, 1.6, 2.1), k, g, trail: 0.3, size: 1.9, a, b });
      }
      for (let i = 0; i < n(90); i++) {
        const q = (i / n(90)) * Math.PI * 2;
        star([Math.cos(q) * 70, Math.sin(q) * 70 * 0.55, Math.sin(q) * 70 * 0.7], { delay: 0.75, life: 2.2 * vary(), k: 1.5, g: 4, trail: 0.12, strobe: 1, size: 1.7, a: silver, b: gold });
      }
      break;
    }
    case 'mega': {
      const dim = (x: RGB, f = 0.55): RGB => [x[0] * f, x[1] * f, x[2] * f];
      // many overlapping additive stars: keep each one dim or the sky whites out
      for (let i = 0; i < 600; i++) star(scale(sphere(r), range(r, 52, 76)), { life: 5 * vary(), k: 1.25, g: 7, trail: 1.3, size: 1.3, a: dim(gold), b: dim(ember) });
      const ring = 9;
      const reach = 46;
      for (let i = 0; i < ring; i++) {
        const q = (i / ring) * Math.PI * 2;
        const p: Vec3 = [at[0] + Math.cos(q) * reach, at[1] + Math.sin(q) * reach * 0.75, at[2] + range(r, -6, 6)];
        const delay = 0.9 + (i % 3) * 0.14;
        for (let j = 0; j < 8; j++) crossette(p, delay, range(r, 22, 32), dim(gold, 0.8), 8, dim(i % 2 ? a : c, 0.8), dim(i % 2 ? b : d, 0.8), 0.85);
      }
      // golden rain left hanging under the crown
      for (let i = 0; i < 170; i++) {
        const dir = sphere(r);
        star([range(r, -3, 3), range(r, -3, 1), range(r, -3, 3)], {
          p: [at[0] + dir[0] * 40, at[1] + dir[1] * 28, at[2] + dir[2] * 18], delay: range(r, 1.6, 2.6), life: range(r, 2.4, 3.6), k: 0.9, g: 8, trail: 0.9, size: 1.1, a: dim(gold), b: dim(ember),
        });
      }
      break;
    }
  }
  return out;
}
