import { describe, expect, it } from 'vitest';
import { AUTO_REBUILD_SECONDS, ClimaxDirector, type ClimaxDeps } from '../src/core/ClimaxDirector';
import { createEventBus } from '../src/core/PartyEventBus';
import { Scheduler } from '../src/core/Scheduler';
import { createStateMachine } from '../src/core/StateMachine';

const setup = () => {
  let t = 0;
  const scheduler = new Scheduler(() => t);
  const bus = createEventBus({ now: () => t });
  const sm = createStateMachine(bus, { title: 't', headline: 'h', targetTime: 10_000_000, ytVideoId: '3o0T4z6oT4Y' }, { now: () => t });
  const log: string[] = [];
  const rebuilds: number[] = [];
  const deps: ClimaxDeps = {
    salvo() {}, ignite() {}, fanfare() {}, airhorn() {}, confetti() {}, danmaku() {}, towersCamera() {},
    overdrive: (on) => log.push(`overdrive ${on} @${t / 1000}`),
    landmarks: () => log.push('landmarks'),
    hit: (h) => sm.damage(h),
    towerStanding: () => sm.state.tower.status === 'standing',
    grapesRunning: () => false,
    concertVolume() {},
    rebuild: () => { rebuilds.push(t / 1000); bus.dispatch('tower:rebuild', {}); },
  };
  const director = new ClimaxDirector(deps, scheduler.scope('climax'), { toTowers: '' }, scheduler.scope('auto-rebuild'));
  bus.on('tower:status', ({ status }) => director.towerStatus(status));
  sm.start();
  const run = (seconds: number) => {
    for (const end = t + seconds * 1000; t < end;) { t += 100; sm.evaluate(t); scheduler.update(t); }
  };
  return { bus, sm, director, run, log, rebuilds, scheduler };
};

describe('automated climax', () => {
  it('turns overdrive and the landmark towers on at zero', () => {
    const { director, log } = setup();
    director.start(1);
    expect(log).toEqual(['overdrive true @0', 'landmarks']);
  });

  it('rebuilds KLCC two minutes after it has collapsed', () => {
    const { director, run, sm, rebuilds } = setup();
    director.start(1);
    run(23.5);
    expect(sm.state.tower.status).toBe('collapsed');
    run(AUTO_REBUILD_SECONDS - 1);
    expect(rebuilds).toEqual([]);
    run(2);
    expect(rebuilds).toHaveLength(1);
    expect(rebuilds[0]).toBeCloseTo(23.2 + AUTO_REBUILD_SECONDS, 0);
    run(4.5);
    expect(sm.state.tower).toEqual({ hp: 100, status: 'standing' });
  });

  it('keeps the rebuild when the show is cancelled', () => {
    const { director, run, rebuilds } = setup();
    director.start(1);
    run(30);
    director.cancel();
    run(AUTO_REBUILD_SECONDS);
    expect(rebuilds).toHaveLength(1);
  });

  it('drops the pending rebuild on reset and on rehearsal', () => {
    for (const type of ['countdown:reset', 'countdown:rehearse'] as const) {
      const { director, run, bus, rebuilds } = setup();
      director.start(1);
      run(40);
      director.cancel();
      bus.dispatch(type, { targetTime: 10_000_000 });
      run(AUTO_REBUILD_SECONDS + 10);
      expect(rebuilds, type).toEqual([]);
    }
  });
});
