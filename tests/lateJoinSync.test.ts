import { describe, expect, it, vi } from 'vitest';
import { createCommand, REHEARSE_LEAD_MS } from '../src/core/liveSync';
import { createGrapeCommandHandler, createStageCommandHandler, GRAPE_DONE_HOLD_MS } from '../src/core/liveRoomState';
import { createEventBus } from '../src/core/PartyEventBus';
import { createStateMachine } from '../src/core/StateMachine';
import { createGrapeTimer, grapeRunDuration, PREP_COUNT, PREP_GAP } from '../src/features/GrapeTimer';

const MIDNIGHT = Date.UTC(2027, 0, 1, 0, 0, 0);

function setupStage(initialNow: number) {
  let t = initialNow;
  const bus = createEventBus({ now: () => t });
  const sm = createStateMachine(
    bus,
    { title: 'T0', headline: 'H0', targetTime: MIDNIGHT, ytVideoId: '3o0T4z6oT4Y' },
    { now: () => t },
  );
  const phases: { from: string | null; to: string; late: boolean; at: number }[] = [];
  const seconds: number[] = [];
  const overdrives: boolean[] = [];
  bus.on('phase:changed', (e) => phases.push({ ...e, at: t }));
  bus.on('countdown:second', (e) => seconds.push(e.sec));
  bus.on('ui:overdrive', ({ on }) => overdrives.push(on));
  sm.start();

  const handler = createStageCommandHandler({
    applyScreens: () => {},
    applyDanmaku: () => {},
    applyConfig: (patch) => {
      bus.dispatch('config:apply', {
        title: patch.title ?? sm.state.title,
        headline: patch.headline ?? sm.state.headline,
        targetTime: patch.targetTime ?? sm.state.targetTime,
        ytVideoId: sm.state.ytVideoId,
      });
    },
    rehearse: (targetTime) => bus.dispatch('countdown:rehearse', { targetTime }),
    celebrate: (at) => bus.dispatch('countdown:celebrate', { at }),
    reset: (targetTime) => bus.dispatch('countdown:reset', { targetTime }),
    setOverdrive: (on) => sm.setOverdrive(on),
    triggerFx: () => {},
    defaultTarget: () => MIDNIGHT,
    getState: () => ({ phase: sm.state.phase, targetTime: sm.state.targetTime, towerStatus: sm.state.tower.status }),
  });

  const advance = (ms: number) => {
    for (const end = t + ms; t < end;) {
      t = Math.min(end, t + 100);
      sm.evaluate(t);
    }
  };
  return { sm, bus, handler, phases, seconds, overdrives, advance, now: () => t, setNow: (v: number) => { t = v; } };
}

describe('stage late-join sync', () => {
  it('late join 1s into rehearse10 enters final10 and hits celebrating at the same instant', () => {
    const cmdTs = MIDNIGHT - 3_600_000;
    const online = setupStage(cmdTs);
    const cmd = createCommand({ type: 'show', action: 'rehearse10' }, cmdTs);
    online.handler(cmd, { retained: false });

    const late = setupStage(cmdTs + 1000);
    late.handler(cmd, { retained: true });

    expect(late.sm.state.phase).toBe('final10');
    expect(late.seconds[0]).toBe(10);
    expect(late.sm.state.targetTime).toBe(cmdTs + REHEARSE_LEAD_MS);

    online.advance(REHEARSE_LEAD_MS);
    late.advance(REHEARSE_LEAD_MS - 1000);
    expect(online.sm.state.phase).toBe('celebrating');
    expect(late.sm.state.phase).toBe('celebrating');
    expect(late.phases.at(-1)).toMatchObject({ to: 'celebrating', late: false, at: cmdTs + REHEARSE_LEAD_MS });
  });

  it('distinguishes recent vs late celebrating for rehearse10 and celebrate', () => {
    const cmdTs = MIDNIGHT - 3_600_000;
    const rehearseCmd = createCommand({ type: 'show', action: 'rehearse10' }, cmdTs);

    const recent = setupStage(cmdTs + 15_000);
    recent.handler(rehearseCmd, { retained: true });
    expect(recent.sm.state.phase).toBe('celebrating');
    expect(recent.phases.at(-1)?.late).toBe(false);

    const staleRehearse = setupStage(cmdTs + 60_000);
    staleRehearse.handler(rehearseCmd, { retained: true });
    expect(staleRehearse.sm.state.phase).toBe('celebrating');
    expect(staleRehearse.phases.at(-1)?.late).toBe(true);

    const staleCelebrate = setupStage(cmdTs + 60_000);
    staleCelebrate.handler(createCommand({ type: 'show', action: 'celebrate' }, cmdTs), { retained: true });
    expect(staleCelebrate.sm.state.phase).toBe('celebrating');
    expect(staleCelebrate.phases.at(-1)?.late).toBe(true);
  });

  it('retained reset arriving 5 minutes after real midnight stays late:true', () => {
    const resetTs = MIDNIGHT - 600_000;
    const late = setupStage(MIDNIGHT + 5 * 60_000);
    late.handler(createCommand({ type: 'show', action: 'reset' }, resetTs), { retained: true });
    expect(late.sm.state.phase).toBe('celebrating');
    expect(late.phases.at(-1)?.late).toBe(true);
  });

  it('resolves /config vs /show (rehearse10) identically in either delivery order', () => {
    const base = MIDNIGHT - 3_600_000;
    const cfg = createCommand({ type: 'config', title: 'NewTitle', headline: 'NewHead', targetTime: MIDNIGHT + 5000 }, base);
    const reh = createCommand({ type: 'show', action: 'rehearse10' }, base + 2000);

    // Order A: config then rehearse
    const a = setupStage(base + 3000);
    a.handler(cfg, { retained: true });
    a.handler(reh, { retained: true });

    // Order B: rehearse then older config
    const b = setupStage(base + 3000);
    b.handler(reh, { retained: true });
    const phaseCountBefore = b.phases.length;
    b.handler(cfg, { retained: true });

    expect(a.sm.state.targetTime).toBe(reh.ts + REHEARSE_LEAD_MS);
    expect(b.sm.state.targetTime).toBe(reh.ts + REHEARSE_LEAD_MS);
    expect(a.sm.state.phase).toBe('final10');
    expect(b.sm.state.phase).toBe('final10');
    expect(a.sm.state.title).toBe('NewTitle');
    expect(b.sm.state.title).toBe('NewTitle');
    expect(a.sm.state.headline).toBe('NewHead');
    expect(b.sm.state.headline).toBe('NewHead');
    // Older config must not disrupt final10 phase
    expect(b.phases.length).toBe(phaseCountBefore);
  });

  it('resolves /overdrive vs /show (reset / rehearse10) identically in either delivery order', () => {
    const base = MIDNIGHT - 3_600_000;

    // Older overdriveOn + newer reset -> overdrive ends false
    const oldOd = createCommand({ type: 'show', action: 'overdriveOn' }, base);
    const newReset = createCommand({ type: 'show', action: 'reset' }, base + 1000);

    const a = setupStage(base + 2000);
    a.handler(oldOd, { retained: true });
    a.handler(newReset, { retained: true });
    const b = setupStage(base + 2000);
    b.handler(newReset, { retained: true });
    b.handler(oldOd, { retained: true });
    expect(a.sm.state.overdrive).toBe(false);
    expect(b.sm.state.overdrive).toBe(false);

    // Older rehearse10 + newer overdriveOn -> overdrive ends true
    const oldReh = createCommand({ type: 'show', action: 'rehearse10' }, base);
    const newOd = createCommand({ type: 'show', action: 'overdriveOn' }, base + 1000);

    const c = setupStage(base + 2000);
    c.handler(oldReh, { retained: true });
    c.handler(newOd, { retained: true });
    const d = setupStage(base + 2000);
    d.handler(newOd, { retained: true });
    d.handler(oldReh, { retained: true });
    expect(c.sm.state.overdrive).toBe(true);
    expect(d.sm.state.overdrive).toBe(true);
  });
});

function setupGrapes(initialNow: number) {
  let t = initialNow;
  let target = MIDNIGHT;
  let armed = t < target;
  let finished = false;
  const bus = createEventBus({ now: () => t });
  const plays: { name: string; at: number; last: boolean }[] = [];
  const audio = {
    now: 100,
    play: (name: 'bell' | 'prepChime', o?: { last?: boolean; at?: number }) => {
      plays.push({ name, at: o?.at ?? 0, last: !!o?.last });
    },
    cancelBells: () => { plays.length = 0; },
  };
  const timer = createGrapeTimer(bus, audio, { mode: 'spain', prep: true, auto: true, underTable: false }, () => t);
  const ticks: { index: number; prep: number; done: boolean }[] = [];
  bus.on('grapes:tick', (e) => { finished = e.done; ticks.push(e); });

  const step = () => {
    if (armed && t >= target) {
      armed = false;
      timer.mode = 'spain';
      timer.start({ skipPrep: true, at: target });
    }
    if (timer.running) timer.update(t);
  };
  const rearm = (next = target) => {
    timer.reset();
    finished = false;
    target = next;
    armed = t < target;
    step();
  };
  const begin = (mode: 'spain' | 'fast', origin?: number, opts?: { skipPrep?: boolean }) => {
    armed = false;
    finished = false;
    timer.mode = mode;
    timer.start({ ...opts, at: origin });
  };
  const stop = () => {
    timer.reset();
    finished = false;
    armed = target === MIDNIGHT ? t < target : false;
    step();
  };
  const handler = createGrapeCommandHandler({
    now: () => t,
    defaultTarget: () => MIDNIGHT,
    getTarget: () => target,
    rearm,
    begin,
    stop,
  });

  return {
    timer, plays, ticks, handler, rearm: vi.fn(rearm),
    get target() { return target; },
    get armed() { return armed; },
    get finished() { return finished; },
    setNow: (v: number) => { t = v; },
  };
}

describe('grapes late-join sync', () => {
  it('late join 10s into grapes36 jumps to grape #3 and schedules only remaining bells', () => {
    const startTs = MIDNIGHT - 3_600_000;
    const prepMs = PREP_COUNT * PREP_GAP; // 3800ms
    // 10s after startTs = 6.2s past grape 1 -> floor(6200/3000) + 1 = grape #3
    const g = setupGrapes(startTs + 10_000);
    g.handler(createCommand({ type: 'show', action: 'grapes36' }, startTs), { retained: true });

    expect(g.ticks.at(-1)).toEqual({ index: 3, prep: 0, done: false });
    expect(g.plays.filter((p) => p.name === 'prepChime')).toHaveLength(0);
    // Grapes 4..12 are future bells (9 bells left)
    const grapeBells = g.plays.filter((p) => p.name === 'bell');
    expect(grapeBells).toHaveLength(9);
    expect(grapeBells[0]!.at).toBeCloseTo(100 + (prepMs + 3 * 3000 - 10_000) / 1000, 2);
    expect(grapeBells.at(-1)!.last).toBe(true);
  });

  it('late join into rehearse10 counts remaining seconds before zero and skips prep after zero', () => {
    const cmdTs = MIDNIGHT - 3_600_000;
    const rehearse = createCommand({ type: 'show', action: 'rehearse10' }, cmdTs);

    // 2s in -> still counting down ~8.4s
    const before = setupGrapes(cmdTs + 2000);
    before.handler(rehearse, { retained: true });
    expect(before.timer.running).toBe(false);
    expect(before.armed).toBe(true);
    expect(before.target).toBe(cmdTs + REHEARSE_LEAD_MS);
    expect(before.target - (cmdTs + 2000)).toBe(8400);

    // 15s in -> 4.6s past zero -> grape #2 with skipPrep
    const after = setupGrapes(cmdTs + 15_000);
    after.handler(rehearse, { retained: true });
    expect(after.timer.running).toBe(true);
    expect(after.ticks.at(-1)).toEqual({ index: 2, prep: 0, done: false });
    expect(after.plays.filter((p) => p.name === 'prepChime')).toHaveLength(0);
  });

  it('ignores expired retained grapes36 / rehearse10 before real midnight and keeps midnight armed', () => {
    const oldTs = MIDNIGHT - 3 * 3_600_000;
    const now = MIDNIGHT - 3_600_000;

    const g1 = setupGrapes(now);
    g1.handler(createCommand({ type: 'show', action: 'grapes36' }, oldTs), { retained: true });
    expect(g1.timer.running).toBe(false);
    expect(g1.armed).toBe(true);
    expect(g1.target).toBe(MIDNIGHT);

    const g2 = setupGrapes(now);
    g2.handler(createCommand({ type: 'show', action: 'rehearse10' }, oldTs), { retained: true });
    expect(g2.timer.running).toBe(false);
    expect(g2.armed).toBe(true);
    expect(g2.target).toBe(MIDNIGHT);

    // Within GRAPE_DONE_HOLD_MS after finishing, retained run still shows done
    const justFinishedNow = oldTs + grapeRunDuration('spain', false) + GRAPE_DONE_HOLD_MS - 1000;
    const g3 = setupGrapes(justFinishedNow);
    g3.handler(createCommand({ type: 'show', action: 'grapes36' }, oldTs), { retained: true });
    expect(g3.finished).toBe(true);
    expect(g3.ticks.at(-1)?.done).toBe(true);
  });

  it('grapesStop stops active run or rehearsal without disarming future real midnight', () => {
    const base = MIDNIGHT - 3_600_000;

    // Stopping a manual grapes36 run before midnight keeps midnight armed
    const g1 = setupGrapes(base + 5000);
    g1.handler(createCommand({ type: 'show', action: 'grapes36' }, base), { retained: false });
    expect(g1.timer.running).toBe(true);
    g1.handler(createCommand({ type: 'show', action: 'grapesStop' }, base + 5000), { retained: false });
    expect(g1.timer.running).toBe(false);
    expect(g1.target).toBe(MIDNIGHT);
    expect(g1.armed).toBe(true);

    // Stopping a rehearsal disarms the rehearsal target
    const g2 = setupGrapes(base + 2000);
    g2.handler(createCommand({ type: 'show', action: 'rehearse10' }, base), { retained: false });
    expect(g2.target).toBe(base + REHEARSE_LEAD_MS);
    g2.handler(createCommand({ type: 'show', action: 'grapesStop' }, base + 2000), { retained: false });
    expect(g2.timer.running).toBe(false);
    expect(g2.armed).toBe(false);
  });
});
