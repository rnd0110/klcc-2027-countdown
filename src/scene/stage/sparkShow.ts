import type { Phase } from '../../core/types';
import { LIP_EMITTERS } from './layout';

/** One emitter's jet: it opens at `start` (seconds), closes at `end` and reaches `height`. */
export interface Jet { emitter: number; start: number; end: number; height: number }

export interface ShowInput { time: number; phase: Phase; hot: boolean; bass: number; reducedMotion: boolean }

const lip = Array.from({ length: LIP_EMITTERS }, (_, i) => i);
const SHOOTERS = [LIP_EMITTERS, LIP_EMITTERS + 1];

const wall = (t: number, height: number, hold: number, emitters = lip): Jet[] =>
  emitters.map((emitter) => ({ emitter, start: t, end: t + hold, height }));
const sweep = (t: number, height: number, leftToRight: boolean): Jet[] =>
  lip.map((emitter) => {
    const start = t + (leftToRight ? emitter : LIP_EMITTERS - 1 - emitter) * 0.1;
    return { emitter, start, end: start + 0.45, height };
  });
/** Mirrored pairs, opening from the middle outwards. */
const centreOut = (t: number, height: number): Jet[] =>
  lip.map((emitter) => {
    const start = t + Math.floor(Math.abs(emitter - (LIP_EMITTERS - 1) / 2)) * 0.18;
    return { emitter, start, end: start + 0.5, height };
  });

/** Decides when the Sparkular jets fire: rare bursts before midnight, wave patterns after. */
export function createSparkShow() {
  let next = 0;
  let last = -99;
  let step = 0;
  let lastBass = 0;
  let lastHot = false;
  return {
    cues(c: ShowInput): Jet[] {
      const drop = c.bass > 0.8 && lastBass <= 0.8;
      lastBass = c.bass;
      const opening = c.hot && !lastHot;
      lastHot = c.hot;
      if (c.reducedMotion) return [];
      const t = c.time;
      if (c.hot) {
        if (opening) {
          next = t + 2.2;
          step = 0;
          return [...wall(t, 15, 1.3), ...wall(t, 7, 1.6, SHOOTERS)];
        }
        if (t < next) return [];
        const k = step++ % 6;
        next = t + (k === 5 ? 2.2 : 1.5);
        if (k === 0 || k === 2) return sweep(t, 11.5, k === 0);
        if (k === 1 || k === 4) return [...centreOut(t, 13), ...wall(t, 6, 1.1, SHOOTERS)];
        if (k === 3) return [...sweep(t, 10, true), ...sweep(t, 10, false)];
        return wall(t, 14.5, 0.9);
      }
      if (c.phase === 'final10') {
        if (t < next) return [];
        next = t + 1.9;
        return step++ % 2 ? centreOut(t, 11) : sweep(t, 10.5, step % 4 === 1);
      }
      // ceremony: only a big drop, and not often
      if (!drop || t - last < 14) return [];
      last = t;
      return wall(t, 7 + (step++ % 4), 0.5);
    },
  };
}
