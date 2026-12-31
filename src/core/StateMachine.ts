import type { PartyConfig, Phase, TowerStatus } from './types';
import type { PartyEventBus, SharedEvents } from './PartyEventBus';

export interface AppState extends PartyConfig {
  phase: Phase; zen: boolean; overdrive: boolean; tower: { hp: number; status: TowerStatus };
}
export interface StateMachine {
  readonly state: Readonly<AppState>;
  start(): void;
  /** Called every 100 ms and on visibilitychange. */
  evaluate(now: number): void;
  setZen(on: boolean): void;
  setOverdrive(on: boolean): void;
  /** Used by the bus handler and by ClimaxDirector's local hits. */
  damage(hit: SharedEvents['tower:damage']): void;
}

export const COLLAPSE_MS = 5200;
export const REBUILD_MS = 4200;
const LATE_MS = 30_000;

export function createStateMachine(
  bus: PartyEventBus,
  config: PartyConfig,
  opts: { now?: () => number } = {},
): StateMachine {
  const now = opts.now ?? (() => Date.now());
  const state: AppState = { ...config, phase: 'countdown', zen: false, overdrive: false, tower: { hp: 100, status: 'standing' } };
  let started = false;
  let lastTotal = -1;
  let lastSecond = -1;
  let statusSince = 0;

  const setStatus = (status: TowerStatus) => {
    state.tower = { ...state.tower, status };
    statusSince = now();
    bus.emit('tower:status', { status });
    bus.emit('tower:hp', { hp: state.tower.hp, status });
  };
  const resetTower = () => {
    state.tower = { hp: 100, status: state.tower.status };
    setStatus('standing');
  };
  const setPhase = (to: Phase, late: boolean, from: Phase | null = state.phase) => {
    state.phase = to;
    bus.emit('phase:changed', { from, to, late });
  };
  const phaseFor = (diff: number): Phase => (diff <= 0 ? 'celebrating' : diff <= 10_000 ? 'final10' : 'countdown');

  const tick = (diff: number) => {
    const total = Math.max(0, Math.ceil(diff / 1000));
    if (total === lastTotal) return;
    lastTotal = total;
    bus.emit('countdown:tick', {
      totalSec: total,
      days: Math.floor(total / 86400),
      hours: Math.floor(total / 3600) % 24,
      mins: Math.floor(total / 60) % 60,
      secs: total % 60,
    });
  };

  const evaluate = (at: number) => {
    if (!started) return;
    if (state.tower.status === 'collapsing' && at - statusSince >= COLLAPSE_MS) setStatus('collapsed');
    else if (state.tower.status === 'rebuilding' && at - statusSince >= REBUILD_MS) resetTower();

    const diff = state.targetTime - at;
    const next = phaseFor(diff);
    // phases only move forward here; going back is an explicit intent
    const order: Record<Phase, number> = { countdown: 0, final10: 1, celebrating: 2 };
    if (order[next] > order[state.phase]) setPhase(next, next === 'celebrating' && diff < -LATE_MS);
    tick(diff);
    if (state.phase === 'final10') {
      const sec = Math.ceil(diff / 1000);
      if (sec >= 1 && sec <= 10 && sec !== lastSecond) {
        lastSecond = sec;
        bus.emit('countdown:second', { sec });
      }
    }
  };

  /** Re-derive the phase after the target moved (any direction). */
  const retarget = (targetTime: number, late: boolean) => {
    state.targetTime = targetTime;
    lastTotal = -1;
    lastSecond = -1;
    const at = now();
    const next = phaseFor(targetTime - at);
    setPhase(next, next === 'celebrating' && late);
    evaluate(at);
  };

  const damage = (hit: SharedEvents['tower:damage']) => {
    if (state.tower.status !== 'standing' || !Number.isFinite(hit.amount) || hit.amount <= 0) return;
    const hp = Math.max(0, state.tower.hp - hit.amount);
    state.tower = { hp, status: 'standing' };
    bus.emit('tower:hit', { hit, hp });
    bus.emit('tower:hp', { hp, status: 'standing' });
    if (hp === 0) setStatus('collapsing');
  };

  bus.on('tower:damage', (hit) => damage(hit));
  bus.on('tower:rebuild', () => { if (state.tower.status === 'collapsed') setStatus('rebuilding'); });
  bus.on('countdown:rehearse', ({ targetTime }) => { resetTower(); retarget(targetTime, now() - targetTime > LATE_MS); });
  bus.on('countdown:reset', ({ targetTime }) => { resetTower(); retarget(targetTime, now() - targetTime > LATE_MS); });
  bus.on('countdown:celebrate', (p) => { const target = Math.min(p?.at ?? now(), now()); retarget(target, now() - target > LATE_MS); });
  bus.on('config:apply', (c) => {
    Object.assign(state, { title: c.title, headline: c.headline, ytVideoId: c.ytVideoId });
    if (c.targetTime !== state.targetTime) {
      resetTower();
      retarget(c.targetTime, now() - c.targetTime > LATE_MS);
    }
  });
  bus.on('yt:load', ({ videoId }) => { state.ytVideoId = videoId; });

  return {
    state,
    start() {
      if (started) return;
      started = true;
      const diff = state.targetTime - now();
      const phase = phaseFor(diff);
      setPhase(phase, phase === 'celebrating', null);
      evaluate(now());
    },
    evaluate,
    setZen(on) {
      if (state.zen === on) return;
      state.zen = on;
      bus.emit('ui:zen', { on });
    },
    setOverdrive(on) {
      if (state.overdrive === on) return;
      state.overdrive = on;
      bus.emit('ui:overdrive', { on });
    },
    damage,
  };
}
