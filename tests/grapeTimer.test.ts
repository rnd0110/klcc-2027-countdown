import { describe, expect, it } from 'vitest';
import { createEventBus } from '../src/core/PartyEventBus';
import { createGrapeTimer } from '../src/features/GrapeTimer';

const setup = (prep: boolean, mode: 'spain' | 'fast' = 'spain') => {
  let t = 5000;
  const bus = createEventBus({ now: () => t });
  const plays: { name: string; at: number; last: boolean }[] = [];
  const audio = {
    now: 10,
    play: (name: string, o?: { at?: number; last?: boolean }) => plays.push({ name, at: o?.at ?? 0, last: !!o?.last }),
    cancelBells: () => { plays.length = 0; },
  };
  const timer = createGrapeTimer(bus, audio, { mode, prep, auto: true, underTable: false }, () => t);
  const ticks: { index: number; prep: number; done: boolean }[] = [];
  bus.on('grapes:tick', (e) => ticks.push(e));
  const jump = (ms: number) => { t += ms; timer.update(t); };
  return { timer, plays, ticks, jump };
};

describe('GrapeTimer', () => {
  it('auto start skips prep, rings bell 1 at once and the 12th at 33s', () => {
    const { timer, plays, ticks, jump } = setup(true);
    timer.start({ skipPrep: true });
    expect(ticks[0]).toEqual({ index: 1, prep: 0, done: false });
    expect(plays).toHaveLength(12);
    expect(plays[0]!.at).toBeCloseTo(10);
    expect(plays[11]!).toMatchObject({ at: 43, last: true });
    jump(33_000);
    expect(ticks.at(-1)!.index).toBe(12);
    jump(3000);
    expect(ticks.at(-1)!.done).toBe(true);
    expect(timer.running).toBe(false);
  });

  it('uses absolute time, so a throttled tab does not drift', () => {
    const { timer, ticks, jump } = setup(false);
    timer.start();
    jump(10_500);
    expect(ticks.at(-1)!.index).toBe(4);
  });

  it('gives four prep chimes first', () => {
    const { timer, plays, ticks, jump } = setup(true, 'fast');
    timer.start();
    expect(plays.filter((p) => p.name === 'prepChime')).toHaveLength(4);
    jump(2000);
    expect(ticks.at(-1)).toEqual({ index: 0, prep: 3, done: false });
    jump(1800);
    expect(ticks.at(-1)!.index).toBe(1);
  });

  it('reset cancels scheduled bells', () => {
    const { timer, plays } = setup(false);
    timer.start();
    timer.reset();
    expect(plays).toHaveLength(0);
    expect(timer.running).toBe(false);
  });
});
