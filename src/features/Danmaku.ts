import { h } from '../ui/dom';
import type { Scope } from '../core/Scheduler';
import { S } from '../content/strings';
import { isBuiltInGif } from './gifs';

const LANES = 5;
const DURATION = 11;
const MAX_AMBIENT = 4;

/**
 * Non-repeating picker. Each cycle visits every item exactly once in a fresh
 * Fisher-Yates order. The first item of a new cycle never equals the last item
 * served in the previous cycle (when there are at least two items).
 */
export function createShuffleBag<T>(items: readonly T[], random: () => number = Math.random): () => T {
  if (items.length === 0) throw new Error('createShuffleBag: items must not be empty');
  let deck: T[] = [];
  let pos = 0;
  let last: { value: T } | null = null;

  const refill = (): void => {
    deck = items.slice();
    for (let i = deck.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [deck[i], deck[j]] = [deck[j]!, deck[i]!];
    }
    if (last && deck.length > 1 && Object.is(deck[0], last.value)) {
      [deck[0], deck[1]] = [deck[1]!, deck[0]!];
    }
    pos = 0;
  };

  return () => {
    if (pos >= deck.length) refill();
    const value = deck[pos++]!;
    last = { value };
    return value;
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

/** Five fixed lanes; a lane is reused only once its last item has cleared the right edge. */
export class Danmaku {
  readonly el = h('div', { class: 'danmaku', 'aria-hidden': 'true' });
  private freeAt = new Array<number>(LANES).fill(0);
  private nextAmbient = createShuffleBag(S.ambientDanmaku);
  reducedMotion = false;
  paused = false;

  constructor(private scope: Scope) {}

  private get live(): number { return this.el.childElementCount; }

  /** Ambient crowd line, drawn from the shuffle bag so no line repeats within a cycle. */
  addAmbient(): void {
    this.add(this.nextAmbient(), false);
  }

  /** `friend` lines are someone else's in the room: not highlighted, and like your own never held back or dropped. */
  add(raw: string, own: boolean, friend = false, host = false): void {
    const person = own || friend;
    if (!raw || (!person && (this.paused || this.live >= MAX_AMBIENT))) return;
    const { gifUrl, text } = person && !host ? parseAudienceDanmaku(raw) : parseDanmakuContent(raw);
    if (!gifUrl && !text) return;

    const now = performance.now();
    const lanes = this.freeAt.map((t, i) => (t <= now ? i : -1)).filter((i) => i >= 0);
    if (!lanes.length && !person) return;
    // every lane busy: a person's line still goes out now, between lanes
    const lane = lanes.length ? lanes[Math.floor(Math.random() * lanes.length)]! : Math.random() * (LANES - 1);
    const slot = Math.round(lane);
    const cls = ['dm', own ? 'dm--own' : '', gifUrl ? 'dm--has-gif' : ''].filter(Boolean).join(' ');
    const item = h('div', { class: cls });

    if (gifUrl) {
      const img = h('img', {
        class: 'dm-gif',
        src: gifUrl,
        alt: text || 'GIF',
        decoding: 'async',
        referrerpolicy: 'no-referrer',
      });
      img.addEventListener('error', () => {
        const fallback = h('span', { class: 'dm-gif-fallback' }, text ? '✨' : '🎆');
        img.replaceWith(fallback);
      }, { once: true });
      item.append(img);
    }
    if (text) {
      item.append(h('span', { class: 'dm-text' }, text));
    }

    item.style.top = `${12 + lane * (22 / (LANES - 1))}vh`;
    this.el.append(item);
    const width = Math.max(item.offsetWidth, gifUrl ? 96 : 0);
    const travel = innerWidth + width;
    let anim: Animation;
    if (this.reducedMotion) {
      item.style.left = `${Math.max(16, Math.random() * (innerWidth - width - 32))}px`;
      this.freeAt[slot] = now + 4000;
      anim = item.animate([{ opacity: 0 }, { opacity: 1, offset: 0.15 }, { opacity: 1, offset: 0.8 }, { opacity: 0 }], { duration: 4000 });
    } else {
      this.freeAt[slot] = now + ((width + 48) / (travel / DURATION)) * 1000;
      anim = item.animate([{ transform: `translateX(${innerWidth}px)` }, { transform: `translateX(${-width}px)` }], { duration: DURATION * 1000 });
    }
    anim.onfinish = () => item.remove();
  }

  clear(): void {
    this.scope.cancel();
    this.el.replaceChildren();
    this.freeAt.fill(0);
  }
}
