import { describe, expect, it } from 'vitest';
import { createEventBus } from '../src/core/PartyEventBus';
import { createStateMachine } from '../src/core/StateMachine';

const setup = (diffMs: number) => {
  let t = 1_000_000;
  const bus = createEventBus({ now: () => t });
  const sm = createStateMachine(bus, { title: 't', headline: 'h', targetTime: t + diffMs, ytVideoId: '3o0T4z6oT4Y' }, { now: () => t });
  const phases: { to: string; late: boolean }[] = [];
  const seconds: number[] = [];
  bus.on('phase:changed', (e) => phases.push({ to: e.to, late: e.late }));
  bus.on('countdown:second', (e) => seconds.push(e.sec));
  const run = (ms: number, step = 100) => { for (let i = 0; i < ms; i += step) { t += step; sm.evaluate(t); } };
  return { bus, sm, phases, seconds, run };
};

describe('StateMachine', () => {
  it('crosses 11 to 10 to 0 once each', () => {
    const { sm, phases, seconds, run } = setup(11_000);
    sm.start();
    run(13_000);
    expect(phases.map((p) => p.to)).toEqual(['countdown', 'final10', 'celebrating']);
    expect(phases.every((p) => !p.late)).toBe(true);
    expect(seconds).toEqual([10, 9, 8, 7, 6, 5, 4, 3, 2, 1]);
  });

  it('reports late:true on a late load', () => {
    const { sm, phases } = setup(-5 * 60_000);
    sm.start();
    expect(phases).toEqual([{ to: 'celebrating', late: true }]);
  });

  it('owns HP, collapses at zero, then rebuilds', () => {
    const { sm, bus, run } = setup(60_000);
    sm.start();
    for (let i = 0; i < 8; i++) bus.dispatch('tower:damage', { amount: 16, side: 'L', azimuth: 1.5, y: 40 });
    expect(sm.state.tower).toEqual({ hp: 0, status: 'collapsing' });
    run(5200);
    expect(sm.state.tower.status).toBe('collapsed');
    bus.dispatch('tower:rebuild', {});
    expect(sm.state.tower.status).toBe('rebuilding');
    run(4200);
    expect(sm.state.tower).toEqual({ hp: 100, status: 'standing' });
  });

  it('returns to countdown on reset and can rehearse', () => {
    const { sm, bus, phases, run } = setup(60_000);
    sm.start();
    bus.dispatch('countdown:celebrate', {});
    expect(sm.state.phase).toBe('celebrating');
    bus.dispatch('countdown:reset', { targetTime: 2_000_000 });
    expect(sm.state.phase).toBe('countdown');
    bus.dispatch('countdown:rehearse', { targetTime: 1_000_000 + 10_400 });
    run(11_000);
    expect(phases.at(-1)?.to).toBe('celebrating');
  });
});
