import { h } from '../ui/dom';
import type { Scope } from '../core/Scheduler';
import { S } from '../content/strings';
import { isBuiltInGif } from './gifs';

export type AmbientPhase = 'countdown' | 'celebrating';
export type DanmakuSize = 'sm' | 'md' | 'lg';

export const DANMAKU_COLOR_COUNT = 8;
const MAX_LANES = 7;
const LANE_TOP_MIN_VH = 11;
const LANE_TOP_SPAN_VH = 29;
const MAX_DURATION_SEC = 14.5;

export interface AmbientCadence {
  lanes: number;
  maxAmbient: number;
  maxGifs: number;
  minInterval: number;
  maxInterval: number;
}

export interface CadenceOptions {
  mobile?: boolean;
  lowTier?: boolean;
  overdrive?: boolean;
}

/** Phase- and device-aware density targets so desktop feels packed and phones stay smooth. */
export function ambientCadence(phase: AmbientPhase, opts: CadenceOptions = {}): AmbientCadence {
  const constrained = Boolean(opts.mobile || opts.lowTier);
  if (phase === 'countdown') {
    return constrained
      ? { lanes: 6, maxAmbient: 5, maxGifs: 2, minInterval: 2.0, maxInterval: 3.3 }
      : { lanes: 7, maxAmbient: 8, maxGifs: 3, minInterval: 1.5, maxInterval: 2.7 };
  }
  if (opts.overdrive) {
    return constrained
      ? { lanes: 6, maxAmbient: 9, maxGifs: 2, minInterval: 0.9, maxInterval: 1.55 }
      : { lanes: 7, maxAmbient: 16, maxGifs: 4, minInterval: 0.58, maxInterval: 1.1 };
  }
  return constrained
    ? { lanes: 6, maxAmbient: 8, maxGifs: 2, minInterval: 1.15, maxInterval: 1.9 }
    : { lanes: 7, maxAmbient: 14, maxGifs: 4, minInterval: 0.78, maxInterval: 1.45 };
}

/**
 * Non-repeating picker. Each cycle visits every item exactly once in a fresh
 * Fisher-Yates order. Across cycle boundaries, none of the recently served items
 * reappear at the start of the next cycle (up to min(10, floor(n / 3)) items, or 1 when n === 2).
 */
export function createShuffleBag<T>(items: readonly T[], random: () => number = Math.random): () => T {
  if (items.length === 0) throw new Error('createShuffleBag: items must not be empty');
  const guardWindow = items.length <= 2 ? items.length - 1 : Math.min(10, Math.floor(items.length / 3));
  let deck: T[] = [];
  let pos = 0;
  const recent: T[] = [];

  const isRecent = (value: T): boolean => recent.some((r) => Object.is(r, value));

  const refill = (): void => {
    deck = items.slice();
    for (let i = deck.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [deck[i], deck[j]] = [deck[j]!, deck[i]!];
    }
    const protect = Math.min(guardWindow, recent.length, deck.length - 1);
    for (let i = 0; i < protect; i++) {
      if (!isRecent(deck[i]!)) continue;
      const candidates: number[] = [];
      for (let j = protect; j < deck.length; j++) {
        if (!isRecent(deck[j]!)) candidates.push(j);
      }
      if (candidates.length > 0) {
        const pick = candidates[Math.floor(random() * candidates.length)]!;
        [deck[i], deck[pick]] = [deck[pick]!, deck[i]!];
      }
    }
    pos = 0;
  };

  return () => {
    if (pos >= deck.length) refill();
    const value = deck[pos++]!;
    if (guardWindow > 0) {
      recent.push(value);
      if (recent.length > guardWindow) recent.shift();
    }
    return value;
  };
}

export interface AmbientPools {
  countdownText: readonly string[];
  celebratingText: readonly string[];
  countdownGifs: readonly string[];
  celebratingGifs: readonly string[];
}

export interface AmbientPick {
  raw: string;
  isGif: boolean;
}

export interface AmbientPicker {
  next(phase: AmbientPhase, opts?: { allowGif?: boolean }): AmbientPick;
}

/**
 * Phase-aware non-repeating ambient picker that mixes text/emoji/kaomoji with
 * spaced built-in GIF reactions (never two GIFs back-to-back).
 */
export function createAmbientPicker(pools: AmbientPools, random: () => number = Math.random): AmbientPicker {
  const bags: Record<AmbientPhase, { text: () => string; gif: (() => string) | null; untilGif: number }> = {
    countdown: {
      text: createShuffleBag(pools.countdownText, random),
      gif: pools.countdownGifs.length > 0 ? createShuffleBag(pools.countdownGifs, random) : null,
      untilGif: 2 + Math.floor(random() * 3),
    },
    celebrating: {
      text: createShuffleBag(pools.celebratingText, random),
      gif: pools.celebratingGifs.length > 0 ? createShuffleBag(pools.celebratingGifs, random) : null,
      untilGif: 2 + Math.floor(random() * 3),
    },
  };

  return {
    next(phase, opts = {}) {
      const state = bags[phase];
      const allowGif = opts.allowGif !== false;
      if (allowGif && state.gif && state.untilGif <= 0) {
        state.untilGif = 4 + Math.floor(random() * 4);
        return { raw: state.gif(), isGif: true };
      }
      if (state.untilGif > 0) state.untilGif--;
      return { raw: state.text(), isGif: false };
    },
  };
}

export interface DanmakuStyle {
  colorIndex: number;
  size: DanmakuSize;
  durationSec: number;
}

export interface StylePickerOptions {
  textLength: number;
  hasGif: boolean;
  mobile: boolean;
  celebrating: boolean;
  overdrive?: boolean;
}

export interface StylePicker {
  pick(opts: StylePickerOptions): DanmakuStyle;
}

/** Varies ambient color (no back-to-back repeats), size tier, and flight speed for depth. */
export function createStylePicker(random: () => number = Math.random): StylePicker {
  let lastColor = -1;

  return {
    pick({ textLength, hasGif, mobile, celebrating, overdrive }) {
      let colorIndex = Math.floor(random() * DANMAKU_COLOR_COUNT);
      if (DANMAKU_COLOR_COUNT > 1 && colorIndex === lastColor) {
        colorIndex = (colorIndex + 1 + Math.floor(random() * (DANMAKU_COLOR_COUNT - 1))) % DANMAKU_COLOR_COUNT;
      }
      lastColor = colorIndex;

      let size: DanmakuSize = 'md';
      if (!hasGif) {
        const roll = random();
        if (textLength <= 14) {
          size = roll < 0.36 ? 'lg' : roll < 0.84 ? 'md' : 'sm';
        } else if (textLength <= 24) {
          size = roll < 0.16 ? 'lg' : roll < 0.76 ? 'md' : 'sm';
        } else {
          size = roll < 0.65 ? 'md' : 'sm';
        }
      }

      const [minBase, maxBase] = size === 'lg'
        ? (mobile ? [6.6, 8.2] : [7.8, 9.8])
        : size === 'sm'
          ? (mobile ? [8.4, 10.6] : [10.4, 13.0])
          : (mobile ? [7.4, 9.4] : [9.0, 11.6]);

      const paceFactor = celebrating ? (overdrive ? 0.9 : 0.94) : 1.04;
      const durationSec = (minBase + random() * (maxBase - minBase)) * paceFactor;
      return { colorIndex, size, durationSec };
    },
  };
}

export interface LaneWindow {
  tailClearAt: number;
  exitAt: number;
}

/** True when a new item can enter `lane` at `now` without overlapping or overtaking the previous item. */
export function isLaneFree(
  lane: LaneWindow,
  now: number,
  width: number,
  viewportWidth: number,
  durationSec: number,
): boolean {
  if (now < lane.tailClearAt) return false;
  if (lane.exitAt <= now) return true;
  const travel = viewportWidth + width;
  const reachLeftMs = (viewportWidth / (travel / durationSec)) * 1000;
  return now + reachLeftMs >= lane.exitAt;
}

/**
 * Returns a collision-free duration for `lane` at `now`, gently slowing down if needed
 * so a faster item never overtakes a slower item ahead, or null if the lane cannot fit safely.
 */
export function safeDurationForLane(
  lane: LaneWindow,
  now: number,
  width: number,
  viewportWidth: number,
  desiredSec: number,
  maxSec = MAX_DURATION_SEC,
): number | null {
  if (now < lane.tailClearAt) return null;
  if (isLaneFree(lane, now, width, viewportWidth, desiredSec)) return desiredSec;
  if (viewportWidth <= 0) return null;
  const neededSec = ((lane.exitAt - now) / 1000) * ((viewportWidth + width) / viewportWidth) + 0.15;
  return neededSec <= maxSec ? Math.max(desiredSec, neededSec) : null;
}

export function computeLaneWindow(
  now: number,
  width: number,
  viewportWidth: number,
  durationSec: number,
  gap = 44,
): LaneWindow {
  const travel = viewportWidth + width;
  const speed = travel / durationSec;
  return {
    tailClearAt: now + ((width + gap) / speed) * 1000,
    exitAt: now + durationSec * 1000,
  };
}

export interface ParsedDanmaku {
  gifUrl: string | null;
  text: string;
}

const IMAGE_EXT_RE = /\.(?:gif|webp|png|jpe?g|apng)$/i;
const MEDIA_HOST_RE = /(?:^|\.)(?:giphy|tenor)\.com$/i;

function toSafeHttpsUrl(raw: string): string | null {
  try {
    const url = new URL(raw);
    return url.protocol === 'https:' ? url.href : null;
  } catch {
    return null;
  }
}

function isLikelyImageUrl(href: string): boolean {
  try {
    const url = new URL(href);
    if (url.protocol !== 'https:') return false;
    if (IMAGE_EXT_RE.test(url.pathname)) return true;
    if (MEDIA_HOST_RE.test(url.hostname)) return true;
    if (url.hostname === 'fonts.gstatic.com' && url.pathname.includes('/notoemoji/')) return true;
    return false;
  } catch {
    return false;
  }
}

/**
 * Pure parser for rich danmaku messages.
 * Supports plain text, emoji, kaomoji, inline `gif:<https-url>` tokens (with optional caption),
 * and direct safe `https://` image/GIF URLs. Unsafe protocols (http:, javascript:, data:) are rejected.
 */
export function parseDanmakuContent(raw: string): ParsedDanmaku {
  const trimmed = raw.trim();
  if (!trimmed) return { gifUrl: null, text: '' };

  const tokenMatch = /(?:^|\s)gif:(\S+)/i.exec(trimmed);
  if (tokenMatch) {
    const candidate = tokenMatch[1] ?? '';
    const gifUrl = toSafeHttpsUrl(candidate);
    const before = trimmed.slice(0, tokenMatch.index).trim();
    const after = trimmed.slice(tokenMatch.index + tokenMatch[0].length).trim();
    const text = [before, after].filter(Boolean).join(' ').trim();
    return { gifUrl, text };
  }

  const urlMatch = /^(https:\/\/\S+)(?:\s+(.*))?$/i.exec(trimmed);
  if (urlMatch) {
    const candidate = urlMatch[1] ?? '';
    const safeUrl = toSafeHttpsUrl(candidate);
    if (safeUrl && isLikelyImageUrl(safeUrl)) {
      return { gifUrl: safeUrl, text: (urlMatch[2] ?? '').trim() };
    }
  }

  return { gifUrl: null, text: trimmed };
}

/** For lines typed by the audience: built-in GIFs stay, any other picture is dropped and only the words remain. */
export function parseAudienceDanmaku(raw: string): ParsedDanmaku {
  const parsed = parseDanmakuContent(raw);
  return parsed.gifUrl && !isBuiltInGif(parsed.gifUrl) ? { gifUrl: null, text: parsed.text } : parsed;
}

/** Dynamic multi-lane danmaku wall with non-overtaking speeds, varied styles, and friend priority. */
export class Danmaku {
  readonly el = h('div', { class: 'danmaku', 'aria-hidden': 'true' });
  private lanes: LaneWindow[] = Array.from({ length: MAX_LANES }, () => ({ tailClearAt: 0, exitAt: 0 }));
  private picker = createAmbientPicker({
    countdownText: S.countdownDanmaku,
    celebratingText: S.ambientDanmaku,
    countdownGifs: S.ambientGifs.countdown,
    celebratingGifs: S.ambientGifs.celebrating,
  });
  private styles = createStylePicker();
  private ambientLive = 0;
  private ambientGifsLive = 0;
  private generation = 0;
  reducedMotion = false;
  paused = false;
  overdrive = false;
  /** Counting down to 2028: the crowd's years move on by one. */
  nextYear = false;
  phase: AmbientPhase = 'countdown';

  constructor(private scope: Scope) {}

  private isMobile(): boolean {
    return typeof innerWidth === 'number' && innerWidth < 720;
  }

  private isLowTier(): boolean {
    return typeof document !== 'undefined' && document.body?.dataset.tier === 'low';
  }

  /** Current phase/device cadence config, shared with the ambient scheduler in main.ts. */
  cadence(phase: AmbientPhase = this.phase): AmbientCadence {
    return ambientCadence(phase, {
      mobile: this.isMobile(),
      lowTier: this.isLowTier(),
      overdrive: this.overdrive,
    });
  }

  /** Ambient crowd line, drawn from the phase-aware shuffle bag with built-in GIF pacing. */
  addAmbient(phase: AmbientPhase = this.phase): boolean {
    if (this.paused) return false;
    if (typeof document !== 'undefined' && document.hidden) return false;
    const cfg = this.cadence(phase);
    if (this.ambientLive >= cfg.maxAmbient) return false;
    const pick = this.picker.next(phase, { allowGif: this.ambientGifsLive < cfg.maxGifs });
    return this.spawn(pick.raw, { own: false, friend: false, host: false, ambient: true, phase });
  }

  /** `friend` lines are someone else's in the room: not highlighted as own, and like your own never held back or dropped. */
  add(raw: string, own: boolean, friend = false, host = false): void {
    this.spawn(raw, { own, friend, host, ambient: false, phase: this.phase });
  }

  private spawn(
    raw: string,
    opts: { own: boolean; friend: boolean; host: boolean; ambient: boolean; phase: AmbientPhase },
  ): boolean {
    const { own, friend, host, ambient, phase } = opts;
    const person = own || friend;
    if (!raw || (!person && this.paused)) return false;

    const restrictImages = (person && !host) || ambient;
    const parsed = restrictImages ? parseAudienceDanmaku(raw) : parseDanmakuContent(raw);
    const { gifUrl } = parsed;
    const text = ambient && this.nextYear ? parsed.text.replace(/202[67]/g, (y) => String(Number(y) + 1)) : parsed.text;
    if (!gifUrl && !text) return false;

    const mobile = this.isMobile();
    const cfg = this.cadence(phase);
    if (ambient && this.ambientLive >= cfg.maxAmbient) return false;

    const style = ambient
      ? this.styles.pick({
        textLength: [...text].length,
        hasGif: Boolean(gifUrl),
        mobile,
        celebrating: phase === 'celebrating',
        overdrive: this.overdrive,
      })
      : null;

    const cls = [
      'dm',
      own ? 'dm--own' : friend ? 'dm--friend' : ambient ? 'dm--ambient' : 'dm--system',
      gifUrl ? 'dm--has-gif' : '',
      style ? `dm--${style.size}` : '',
      style ? `dm--c${style.colorIndex}` : '',
    ].filter(Boolean).join(' ');
    const item = h('div', { class: cls });

    let img: HTMLImageElement | null = null;
    if (gifUrl) {
      img = h('img', {
        class: 'dm-gif',
        src: gifUrl,
        alt: text || 'GIF',
        decoding: 'async',
        referrerpolicy: 'no-referrer',
      });
      img.addEventListener('error', () => {
        const fallback = h('span', { class: 'dm-gif-fallback' }, text ? '✨' : '🎆');
        img!.replaceWith(fallback);
      }, { once: true });
      item.append(img);
    }
    if (text) {
      item.append(h('span', { class: 'dm-text' }, text));
    }

    this.el.append(item);
    let width = item.offsetWidth;
    if (gifUrl) {
      const imgWidth = img?.offsetWidth ?? 0;
      const reserved = mobile ? 56 : 76;
      if (imgWidth < 24) width += reserved;
      width = Math.max(width, reserved + 16);
    }

    const now = performance.now();
    const viewportWidth = Math.max(320, innerWidth);
    const laneCount = cfg.lanes;
    const baseDuration = style ? style.durationSec : (mobile ? 8.8 : 10.6);

    const exactLanes: number[] = [];
    const adjustedLanes: { idx: number; dur: number }[] = [];
    for (let i = 0; i < laneCount; i++) {
      const win = this.lanes[i]!;
      if (this.reducedMotion) {
        if (win.tailClearAt <= now) exactLanes.push(i);
      } else if (isLaneFree(win, now, width, viewportWidth, baseDuration)) {
        exactLanes.push(i);
      } else {
        const safe = safeDurationForLane(win, now, width, viewportWidth, baseDuration);
        if (safe !== null) adjustedLanes.push({ idx: i, dur: safe });
      }
    }

    let lanePos: number;
    let durationSec = baseDuration;
    if (exactLanes.length > 0) {
      lanePos = exactLanes[Math.floor(Math.random() * exactLanes.length)]!;
    } else if (adjustedLanes.length > 0) {
      const chosen = adjustedLanes[Math.floor(Math.random() * adjustedLanes.length)]!;
      lanePos = chosen.idx;
      durationSec = chosen.dur;
    } else if (!person) {
      if (ambient) {
        item.remove();
        return false;
      }
      // System callout when all lanes are busy: still show on the soonest-clearing lane.
      let soonest = 0;
      for (let i = 1; i < laneCount; i++) {
        if (this.lanes[i]!.tailClearAt < this.lanes[soonest]!.tailClearAt) soonest = i;
      }
      lanePos = soonest;
    } else {
      // Every lane busy: a person's line still goes out immediately between lanes.
      lanePos = Math.random() * (laneCount - 1);
    }

    const slot = Math.min(laneCount - 1, Math.max(0, Math.round(lanePos)));
    item.style.top = `${LANE_TOP_MIN_VH + lanePos * (LANE_TOP_SPAN_VH / (laneCount - 1))}vh`;

    if (ambient) {
      this.ambientLive++;
      if (gifUrl) this.ambientGifsLive++;
    }

    const gen = this.generation;
    let anim: Animation;
    if (this.reducedMotion) {
      item.style.left = `${Math.max(16, Math.random() * Math.max(0, viewportWidth - width - 32))}px`;
      this.lanes[slot] = { tailClearAt: now + 4000, exitAt: now + 4000 };
      anim = item.animate(
        [{ opacity: 0 }, { opacity: 1, offset: 0.15 }, { opacity: 1, offset: 0.8 }, { opacity: 0 }],
        { duration: 4000 },
      );
    } else {
      const gap = mobile ? 32 : 46;
      const win = computeLaneWindow(now, width, viewportWidth, durationSec, gap);
      if (win.tailClearAt > this.lanes[slot]!.tailClearAt) this.lanes[slot]!.tailClearAt = win.tailClearAt;
      if (win.exitAt > this.lanes[slot]!.exitAt) this.lanes[slot]!.exitAt = win.exitAt;
      anim = item.animate(
        [{ transform: `translateX(${viewportWidth}px)` }, { transform: `translateX(${-width}px)` }],
        { duration: durationSec * 1000 },
      );
    }
    anim.onfinish = () => {
      item.remove();
      if (ambient && this.generation === gen) {
        this.ambientLive = Math.max(0, this.ambientLive - 1);
        if (gifUrl) this.ambientGifsLive = Math.max(0, this.ambientGifsLive - 1);
      }
    };
    return true;
  }

  clear(): void {
    this.generation++;
    this.scope.cancel();
    for (const child of Array.from(this.el.children)) {
      child.getAnimations?.().forEach((a) => a.cancel());
    }
    this.el.replaceChildren();
    this.lanes.forEach((l) => { l.tailClearAt = 0; l.exitAt = 0; });
    this.ambientLive = 0;
    this.ambientGifsLive = 0;
  }
}
