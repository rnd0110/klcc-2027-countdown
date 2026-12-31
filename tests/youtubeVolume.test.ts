import { describe, expect, it } from 'vitest';
import { ClimaxDirector, type ClimaxDeps } from '../src/core/ClimaxDirector';
import { Scheduler } from '../src/core/Scheduler';

describe('concert volume choreography', () => {
  it('ducks at zero and restores 30s later', () => {
    let now = 0;
    const scheduler = new Scheduler(() => now);
    const calls: [number, number, number][] = [];
    const deps: ClimaxDeps = {
      salvo() {}, ignite() {}, fanfare() {}, airhorn() {}, confetti() {}, overdrive() {}, danmaku() {}, towersCamera() {}, hit() {},
      towerStanding: () => false, grapesRunning: () => false,
      concertVolume: (v, s) => calls.push([now / 1000, v, s]),
      landmarks() {}, rebuild() {},
    };
    const director = new ClimaxDirector(deps, scheduler.scope('climax'), { toTowers: '' }, scheduler.scope('rebuild'));
    director.start(1);
    for (now = 0; now <= 31_000; now += 100) scheduler.update(now);
    expect(calls).toEqual([[0, 18, 1.5], [30, 100, 6]]);
  });
});
