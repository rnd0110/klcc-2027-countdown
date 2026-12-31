import type { PaletteId, PartyConfig, Phase, QualityTier, ShellType, TowerStatus, Vec3, YouTubeMode } from './types';
import type { SyncAdapter, SyncEnvelope } from './SyncAdapter';
import { randomSeed } from './rng';

/** SHARED events: serialisable user intents. The only things a SyncAdapter ever transports. */
export interface SharedEvents {
  'fx:launch': { type: ShellType; palette: PaletteId; target: Vec3; hitsTower: boolean };
  'fx:salvo': { count: number; mega: boolean };
  'fx:brocade': Record<string, never>;
  'fx:finale': Record<string, never>;
  'fx:confetti': { intense: boolean };
  'fx:airhorn': Record<string, never>;
  'tower:ignite': Record<string, never>;
  'tower:barrage': Record<string, never>;
  'tower:damage': { amount: number; side: 'L' | 'R'; azimuth: number; y: number };
  'tower:rebuild': Record<string, never>;
  'danmaku:send': { text: string; author?: string };
  'config:apply': PartyConfig;
  'countdown:rehearse': { targetTime: number };
  'countdown:celebrate': Record<string, never>;
  'countdown:reset': { targetTime: number };
  'yt:load': { videoId: string };
}

/** LOCAL events: derived state and per-viewer UI. Never transported. */
export interface LocalEvents {
  'phase:changed': { from: Phase | null; to: Phase; late: boolean };
  'countdown:tick': { totalSec: number; days: number; hours: number; mins: number; secs: number };
  'countdown:second': { sec: number };
  'tower:hp': { hp: number; status: TowerStatus };
  'tower:hit': { hit: SharedEvents['tower:damage']; hp: number };
  'tower:status': { status: TowerStatus };
  'shell:burst': { position: Vec3; type: ShellType; mega: boolean };
  'audio:beat': { step: number; kick: boolean };
  'audio:state': { muted: boolean; edm: boolean };
  'yt:mode': { mode: YouTubeMode; videoId: string };
  'grapes:tick': { index: number; prep: number; done: boolean };
  'combo:changed': { count: number };
  'ui:zen': { on: boolean };
  'ui:overdrive': { on: boolean };
  'ui:insets': { top: number; right: number; bottom: number; left: number };
  'ui:toast': { text: string };
  'quality:changed': { tier: QualityTier };
}

export type AllEvents = SharedEvents & LocalEvents;

export interface EventMeta { id: string; origin: string; at: number; seed: number; remote: boolean }
export type Handler<K extends keyof AllEvents> = (payload: AllEvents[K], meta: EventMeta) => void;

export interface PartyEventBus {
  on<K extends keyof AllEvents>(type: K, fn: Handler<K>): () => void;
  /** Local-only events. */
  emit<K extends keyof LocalEvents>(type: K, payload: LocalEvents[K]): void;
  /** Shared intents: stamps id/origin/at/seed, delivers locally at once, then hands to the adapter. */
  dispatch<K extends keyof SharedEvents>(type: K, payload: SharedEvents[K]): void;
  attach(adapter: SyncAdapter): Promise<void>;
}

const RATE: Partial<Record<keyof SharedEvents, number>> = { 'fx:launch': 8, 'danmaku:send': 1 };
const SEEN_LIMIT = 500;
const STALE_FX_MS = 5000;

export interface BusOptions { now?: () => number; origin?: string; seed?: () => number }

export function createEventBus(opts: BusOptions = {}): PartyEventBus {
  const now = opts.now ?? (() => Date.now());
  const origin = opts.origin ?? randomSeed().toString(36);
  const nextSeed = opts.seed ?? randomSeed;
  const handlers = new Map<keyof AllEvents, Set<Handler<any>>>();
  const seen = new Set<string>();
  const recent = new Map<keyof SharedEvents, number[]>();
  let adapter: SyncAdapter | null = null;
  let counter = 0;

  const deliver = (type: keyof AllEvents, payload: unknown, meta: EventMeta) => {
    for (const fn of [...(handlers.get(type) ?? [])]) {
      try { fn(payload as never, meta); } catch (err) { console.error(`[bus] ${type}`, err); }
    }
  };
  const remember = (id: string) => {
    seen.add(id);
    if (seen.size > SEEN_LIMIT) seen.delete(seen.values().next().value as string);
  };
  const onRemote = (e: SyncEnvelope) => {
    if (e.v !== 1 || seen.has(e.id) || e.origin === origin) return;
    remember(e.id);
    const fx = e.type.startsWith('fx:') || e.type.startsWith('tower:ignite') || e.type === 'tower:barrage';
    if (fx && now() + (adapter?.clockOffset() ?? 0) - e.at > STALE_FX_MS) return;
    deliver(e.type, e.payload, { id: e.id, origin: e.origin, at: e.at, seed: e.seed, remote: true });
  };

  return {
    on(type, fn) {
      let set = handlers.get(type);
      if (!set) handlers.set(type, (set = new Set()));
      set.add(fn as Handler<any>);
      return () => void set.delete(fn as Handler<any>);
    },
    emit(type, payload) {
      deliver(type, payload, { id: '', origin, at: now(), seed: 0, remote: false });
    },
    dispatch(type, payload) {
      const at = now() + (adapter?.clockOffset() ?? 0);
      const limit = RATE[type];
      if (limit) {
        const times = (recent.get(type) ?? []).filter((t) => at - t < 1000);
        if (times.length >= limit) return;
        times.push(at);
        recent.set(type, times);
      }
      const meta: EventMeta = { id: `${origin}-${++counter}`, origin, at, seed: nextSeed(), remote: false };
      remember(meta.id);
      deliver(type, payload, meta);
      adapter?.publish({ v: 1, id: meta.id, type, payload, origin, at, seed: meta.seed } as SyncEnvelope);
    },
    async attach(a) {
      adapter?.disconnect();
      adapter = a;
      await a.connect(onRemote);
    },
  };
}
