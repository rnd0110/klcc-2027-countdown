/** The 00:30 entrance into the 2028 countdown: absolute local times and a wall-clock cue runner. */
export const CLOCK_AT = new Date(2027, 0, 1, 0, 30).getTime();
export const SHOW_SECONDS = 32;
export const SHOW_AT = CLOCK_AT - SHOW_SECONDS * 1000;
export const NEXT_TARGET = new Date(2028, 0, 1).getTime();

export interface Cue {
  /** Seconds after SHOW_AT. */
  t: number;
  /** `state` cues always run, late or not; `moment` cues are dropped once they are stale. */
  kind: 'state' | 'moment';
  run(): void;
}

const STALE_SECONDS = 1;

/** Call `update` often. A visitor who joins late, or a phone that slept, gets no backlog of effects. */
export function createCueRunner(cues: Cue[], onDone: () => void) {
  const queue = [...cues].sort((a, b) => a.t - b.t);
  let i = 0;
  let done = false;
  return {
    update(at: number): void {
      if (done) return;
      const t = (at - SHOW_AT) / 1000;
      while (i < queue.length && queue[i]!.t <= t) {
        const cue = queue[i++]!;
        if (cue.kind === 'state' || t - cue.t <= STALE_SECONDS) cue.run();
      }
      if (t >= SHOW_SECONDS) {
        done = true;
        onDone();
      }
    },
    cancel(): void { done = true; },
    get done() { return done; },
  };
}
