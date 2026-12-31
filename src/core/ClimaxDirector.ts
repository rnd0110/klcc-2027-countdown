import type { ShellType, TowerStatus, Vec3 } from './types';
import type { SharedEvents } from './PartyEventBus';
import { mulberry32, range, type Rng } from './rng';
import type { Scope } from './Scheduler';
import type { ShellSpec } from '../scene/types';
import { createDeck, paletteFor } from '../scene/fireworks/palettes';
import { MAX_ROCKETS } from '../scene/fireworks/barrage';

export type ShellChoice = ShellType | 'auto';

export interface ShowDeps {
  launch(s: ShellSpec): void;
  rockets(): number;
  choice(): ShellChoice;
}

export function makeSpec(r: Rng, type: ShellType, target: Vec3, o: Partial<ShellSpec> = {}): ShellSpec {
  return { type, palette: paletteFor(type, r), target, seed: (r() * 4294967296) >>> 0, mega: type === 'mega', hitsTower: false, ...o };
}

const skyPoint = (r: Rng, x: number): Vec3 => [x, range(r, 58, 122), range(r, -90, -15)];

/** Turns salvo, brocade, finale and overdrive intents into shells. */
export class ShowRunner {
  constructor(private deps: ShowDeps, private scope: Scope, private overdriveScope: Scope) {}

  /** The user's pick, or a walk through the whole catalogue. */
  private picker(r: Rng): () => ShellType {
    const c = this.deps.choice();
    return c === 'auto' ? createDeck(r) : () => c;
  }

  salvo(count: number, mega: boolean, seed: number): void {
    const r = mulberry32(seed);
    const pick = this.picker(r);
    for (let i = 0; i < count; i++) {
      const x = count === 1 ? 0 : -116 + (232 * i) / (count - 1) + range(r, -8, 8);
      const type = mega ? 'mega' : pick();
      const spec = makeSpec(r, type, skyPoint(r, x));
      // megas are huge: space them out so each one reads
      this.scope.after(i * (mega ? 0.28 : 0.09), () => this.deps.launch(spec));
    }
  }

  /** 錦冠千輪: brocade crowns alternating with multi-break crossettes. */
  brocade(seed: number): void {
    const r = mulberry32(seed);
    for (let i = 0; i < 7; i++) {
      const spec = makeSpec(r, i % 2 ? 'crossette' : 'kamuro', [-96 + i * 32, i % 2 ? 104 : 80, -30]);
      this.scope.after(i * 0.22, () => this.deps.launch(spec));
    }
  }

  finale(seed: number): void {
    const r = mulberry32(seed);
    for (let i = 0; i < 9; i++) {
      const spec = makeSpec(r, i % 3 === 0 ? 'mega' : i % 3 === 1 ? 'kamuro' : 'double', skyPoint(r, -112 + i * 28));
      this.scope.after(i * 0.2, () => this.deps.launch(spec));
    }
  }

  setOverdrive(on: boolean, ignite: (seed: number) => void, seed: number): void {
    this.overdriveScope.cancel();
    if (!on) return;
    const r = mulberry32(seed);
    let elapsed = 0;
    const deck = createDeck(r);
    const next = () => {
      if (this.deps.rockets() < MAX_ROCKETS) {
        const type: ShellType = r() < 0.25 ? 'mega' : deck();
        this.deps.launch(makeSpec(r, type, skyPoint(r, range(r, -126, 126))));
      }
      const gap = elapsed > 90 ? 0.6 : 0.27;
      elapsed += gap;
      this.overdriveScope.after(gap, next);
    };
    next();
    this.overdriveScope.every(2.5, () => ignite((r() * 4294967296) >>> 0));
  }
}

export interface ClimaxDeps {
  salvo(count: number, mega: boolean, seed: number): void;
  ignite(seed: number): void;
  fanfare(): void;
  airhorn(): void;
  confetti(): void;
  overdrive(on: boolean): void;
  danmaku(text: string): void;
  towersCamera(seconds: number): void;
  towerStanding(): boolean;
  hit(h: SharedEvents['tower:damage']): void;
  grapesRunning(): boolean;
  concertVolume(volume: number, seconds: number): void;
  /** One volley from each of the background towers. */
  landmarks(seed: number): void;
  rebuild(): void;
}

/** The concert bed sits under the fireworks, then swells back. */
export const CONCERT_DUCK = { level: 18, down: 1.5, holdFor: 30, up: 6 };

export const HIT_TIMES = [10, 12, 14, 16, 18];
/** KLCC stands itself back up this long after it has collapsed. */
export const AUTO_REBUILD_SECONDS = 120;

/**
 * The scripted show after zero. Runs locally on every client with a seed derived from the
 * target time; leaving `celebrating` cancels all of it.
 */
export class ClimaxDirector {
  constructor(private deps: ClimaxDeps, private scope: Scope, private lines: { toTowers: string }, private rebuildScope: Scope) {}

  /**
   * Kept on its own scope: the show being cancelled must not leave the towers down, while a reset
   * or rehearsal stands them up (status `standing`) and so drops the pending rebuild.
   */
  towerStatus(status: TowerStatus): void {
    this.rebuildScope.cancel();
    if (status === 'collapsed') this.rebuildScope.after(AUTO_REBUILD_SECONDS, () => this.deps.rebuild());
  }

  start(seed: number): void {
    this.cancel();
    const d = this.deps;
    const r = mulberry32(seed);
    const s = () => (r() * 4294967296) >>> 0;
    const at = (t: number, fn: () => void) => this.scope.after(t, fn);
    d.concertVolume(CONCERT_DUCK.level, CONCERT_DUCK.down);
    at(CONCERT_DUCK.holdFor, () => d.concertVolume(100, CONCERT_DUCK.up));
    d.overdrive(true);
    d.salvo(7, true, s());
    d.landmarks(s());
    for (const t of [1.2, 3, 5.5, 8, 11, 14.5, 18.5, 24, CONCERT_DUCK.holdFor]) {
      const seed = s();
      at(t, () => d.landmarks(seed));
    }
    d.fanfare();
    d.ignite(s());
    d.confetti();
    at(0.5, () => { if (!d.grapesRunning()) d.airhorn(); });
    for (const t of [2, 4.5]) {
      const a = s();
      const b = s();
      at(t, () => { d.salvo(6, false, a); d.ignite(b); });
    }
    at(9, () => {
      d.danmaku(this.lines.toTowers);
      if (d.towerStanding()) d.towersCamera(8);
    });
    HIT_TIMES.forEach((t, i) => {
      const side = i % 2 ? 'R' : 'L';
      const azimuth = range(r, 1.0, 2.1);
      const y = range(r, 22, 60);
      at(t, () => {
        // one tower takes the whole 100 HP pool; skipped once the user has brought it down
        if (d.towerStanding()) d.hit({ amount: 20, side, azimuth, y });
      });
    });
  }

  cancel(): void { this.scope.cancel(); }
}
