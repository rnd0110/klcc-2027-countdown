import type { GrapeMode } from '../core/types';
import type { PartyEventBus } from '../core/PartyEventBus';
import type { GrapePrefs } from '../core/prefs';

export interface GrapeAudio {
  play(name: 'bell' | 'prepChime', opts?: { last?: boolean; at?: number }): void;
  cancelBells(): void;
  /** AudioContext seconds; 0 while audio is locked. */
  readonly now: number;
}

export interface GrapeTimer {
  readonly running: boolean; mode: GrapeMode; prep: boolean; auto: boolean; underTable: boolean;
  start(o?: { skipPrep?: boolean; at?: number }): void; reset(): void; update(now: number): void;
}

export const INTERVAL: Record<GrapeMode, number> = { spain: 3000, fast: 1000 };
export const PREP_COUNT = 4;
export const PREP_GAP = 950;
export const grapeRunDuration = (mode: GrapeMode, skipPrep = false): number =>
  (skipPrep ? 0 : PREP_COUNT * PREP_GAP) + 12 * INTERVAL[mode];

export function createGrapeTimer(
  bus: PartyEventBus,
  audio: GrapeAudio,
  prefs: GrapePrefs,
  now: () => number = () => Date.now(),
): GrapeTimer {
  let running = false;
  let prepFrom = 0; // 0 when prep was skipped
  let startedAt = 0; // fixed once per run; every index derives from it
  let interval = INTERVAL.spain;
  let scheduled = false;
  let lastKey = '';

  const schedule = (at: number) => {
    if (scheduled || audio.now <= 0) return;
    scheduled = true;
    const when = (ms: number) => audio.now + Math.max(0, ms - at) / 1000;
    if (prepFrom) {
      for (let i = 0; i < PREP_COUNT; i++) {
        const t = prepFrom + i * PREP_GAP;
        if (t >= at - 100) audio.play('prepChime', { at: when(t) });
      }
    }
    for (let i = 0; i < 12; i++) {
      const t = startedAt + i * interval;
      if (t >= at - 100) audio.play('bell', { at: when(t), last: i === 11 });
    }
  };

  const update = (at: number) => {
    if (!running) return;
    schedule(at);
    let index = 0;
    let prep = 0;
    let done = false;
    if (at < startedAt) {
      prep = prepFrom ? Math.max(0, Math.min(PREP_COUNT, Math.floor((at - prepFrom) / PREP_GAP) + 1)) : 0;
    } else {
      const raw = Math.floor((at - startedAt) / interval) + 1;
      done = raw > 12;
      index = Math.min(12, raw);
    }
    const key = `${index}:${prep}:${done}`;
    if (key === lastKey) return;
    lastKey = key;
    if (done) running = false;
    bus.emit('grapes:tick', { index, prep, done });
  };

  return {
    get running() { return running; },
    get mode() { return prefs.mode; },
    set mode(v) { prefs.mode = v; },
    get prep() { return prefs.prep; },
    set prep(v) { prefs.prep = v; },
    get auto() { return prefs.auto; },
    set auto(v) { prefs.auto = v; },
    get underTable() { return prefs.underTable; },
    set underTable(v) { prefs.underTable = v; },
    start(o) {
      if (running) audio.cancelBells();
      const current = now();
      const origin = o?.at ?? current;
      const withPrep = prefs.prep && !o?.skipPrep;
      interval = INTERVAL[prefs.mode];
      prepFrom = withPrep ? origin : 0;
      startedAt = withPrep ? origin + PREP_COUNT * PREP_GAP : origin;
      running = true;
      scheduled = false;
      lastKey = '';
      update(current);
    },
    reset() {
      if (running) audio.cancelBells();
      running = false;
      lastKey = '';
      bus.emit('grapes:tick', { index: 0, prep: 0, done: false });
    },
    update,
  };
}
