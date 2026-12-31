import { afterEach, describe, expect, it } from 'vitest';
import { S } from '../src/content/strings';
import { Scheduler } from '../src/core/Scheduler';
import { createEventBus } from '../src/core/PartyEventBus';
import { createStateMachine } from '../src/core/StateMachine';
import {
  ambientCadence,
  computeLaneWindow,
  createAmbientPicker,
  createShuffleBag,
  createStylePicker,
  Danmaku,
  DANMAKU_COLOR_COUNT,
  isLaneFree,
  parseAudienceDanmaku,
  parseDanmakuContent,
  safeDurationForLane,
} from '../src/features/Danmaku';
import { isBuiltInGif } from '../src/features/gifs';

const EMOJI = /\p{Extended_Pictographic}|\p{Emoji_Presentation}|\u200d|\ufe0f/u;
const KAOMOJI = /\([^)]*[ﾉヮ≧≦ω°▽∀•̀ᴗ́✿✧^o^][^)]*\)|ヾ\(|╰\(|＼\(|✧\*｡|♪┏|☆\*:/;

/** Small seeded PRNG so the shuffle tests are deterministic. */
function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

describe('S.ambientDanmaku', () => {
  it('has at least 150 entries', () => {
    expect(S.ambientDanmaku.length).toBeGreaterThanOrEqual(150);
  });

  it('has no duplicate lines', () => {
    expect(new Set(S.ambientDanmaku).size).toBe(S.ambientDanmaku.length);
  });

  it('keeps every line concise and readable (6 to 36 code points)', () => {
    for (const line of S.ambientDanmaku) {
      const len = [...line].length;
      expect(len, line).toBeGreaterThanOrEqual(6);
      expect(len, line).toBeLessThanOrEqual(36);
    }
  });

  it('includes festive emojis in a lively share of ambient lines', () => {
    const withEmoji = S.ambientDanmaku.filter((line) => EMOJI.test(line));
    expect(withEmoji.length).toBeGreaterThanOrEqual(25);
    expect(withEmoji.length).toBeLessThan(S.ambientDanmaku.length);
  });

  it('includes kaomoji, English and Malay variety', () => {
    expect(S.ambientDanmaku.filter((l) => KAOMOJI.test(l)).length).toBeGreaterThanOrEqual(10);
    expect(S.ambientDanmaku.some((l) => /Selamat Tahun Baru|Cantik|Mantap|Gempak|Terbaik/i.test(l))).toBe(true);
    expect(S.ambientDanmaku.some((l) => /Happy New Year|Cheers|vibes|Let’s go/i.test(l))).toBe(true);
  });
});

describe('S.countdownDanmaku', () => {
  it('has at least 80 unique pre-midnight lines disjoint from celebrating lines', () => {
    expect(S.countdownDanmaku.length).toBeGreaterThanOrEqual(80);
    expect(new Set(S.countdownDanmaku).size).toBe(S.countdownDanmaku.length);
    const celebrating = new Set(S.ambientDanmaku);
    for (const line of S.countdownDanmaku) {
      expect(celebrating.has(line), `overlap: ${line}`).toBe(false);
    }
  });

  it('keeps every countdown line concise and varied (6 to 36 code points)', () => {
    for (const line of S.countdownDanmaku) {
      const len = [...line].length;
      expect(len, line).toBeGreaterThanOrEqual(6);
      expect(len, line).toBeLessThanOrEqual(36);
    }
    expect(S.countdownDanmaku.filter((l) => EMOJI.test(l)).length).toBeGreaterThanOrEqual(25);
    expect(S.countdownDanmaku.filter((l) => KAOMOJI.test(l)).length).toBeGreaterThanOrEqual(8);
  });
});

describe('S.ambientGifs', () => {
  it('only uses built-in curated GIF URLs and survives audience filtering', () => {
    const all = [...S.ambientGifs.countdown, ...S.ambientGifs.celebrating];
    expect(S.ambientGifs.countdown.length).toBeGreaterThanOrEqual(8);
    expect(S.ambientGifs.celebrating.length).toBeGreaterThanOrEqual(15);
    for (const raw of all) {
      const parsed = parseAudienceDanmaku(raw);
      expect(parsed.gifUrl, raw).not.toBeNull();
      expect(isBuiltInGif(parsed.gifUrl!), raw).toBe(true);
    }
  });
});

describe('parseDanmakuContent', () => {
  it('handles plain text, emoji, and kaomoji', () => {
    expect(parseDanmakuContent('  2027 新年快樂！  ')).toEqual({
      gifUrl: null,
      text: '2027 新年快樂！',
    });
    expect(parseDanmakuContent('HUAT AH 🧧✨ (ﾉ◕ヮ◕)ﾉ*:･ﾟ✧')).toEqual({
      gifUrl: null,
      text: 'HUAT AH 🧧✨ (ﾉ◕ヮ◕)ﾉ*:･ﾟ✧',
    });
  });

  it('returns empty fields for blank input', () => {
    expect(parseDanmakuContent('   ')).toEqual({ gifUrl: null, text: '' });
  });

  it('parses gif:<https-url> token alone and with caption', () => {
    const url = 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f386/512.gif';
    expect(parseDanmakuContent(`gif:${url}`)).toEqual({ gifUrl: url, text: '' });
    expect(parseDanmakuContent(`gif:${url} 2027衝啊！`)).toEqual({ gifUrl: url, text: '2027衝啊！' });
    expect(parseDanmakuContent(`乾杯 gif:${url}`)).toEqual({ gifUrl: url, text: '乾杯' });
  });

  it('parses direct safe https image and media URLs', () => {
    const gif = 'https://example.com/party.gif';
    expect(parseDanmakuContent(gif)).toEqual({ gifUrl: gif, text: '' });
    expect(parseDanmakuContent(`${gif} 新年快樂`)).toEqual({ gifUrl: gif, text: '新年快樂' });
    expect(parseDanmakuContent('https://example.com/sticker.webp')).toEqual({
      gifUrl: 'https://example.com/sticker.webp',
      text: '',
    });
    expect(parseDanmakuContent('https://media.giphy.com/media/abc123/giphy.gif')).toEqual({
      gifUrl: 'https://media.giphy.com/media/abc123/giphy.gif',
      text: '',
    });
  });

  it('rejects unsafe protocols such as javascript:, data:, and http:', () => {
    expect(parseDanmakuContent('gif:javascript:alert(1)')).toEqual({ gifUrl: null, text: '' });
    expect(parseDanmakuContent('gif:javascript:alert(1) hi')).toEqual({ gifUrl: null, text: 'hi' });
    expect(parseDanmakuContent('gif:http://example.com/a.gif safe?')).toEqual({ gifUrl: null, text: 'safe?' });
    expect(parseDanmakuContent('gif:data:image/svg+xml,<svg/>')).toEqual({ gifUrl: null, text: '' });
    expect(parseDanmakuContent('http://example.com/insecure.gif')).toEqual({
      gifUrl: null,
      text: 'http://example.com/insecure.gif',
    });
  });

  it('leaves non-image https links as plain text', () => {
    const page = 'https://example.com/nye-2027';
    expect(parseDanmakuContent(page)).toEqual({ gifUrl: null, text: page });
  });
});

describe('createShuffleBag', () => {
  it('throws on an empty list', () => {
    expect(() => createShuffleBag<string>([])).toThrow();
  });

  it('visits every item exactly once per cycle', () => {
    const items = Array.from({ length: 13 }, (_, i) => `item-${i}`);
    const draw = createShuffleBag(items, seeded(42));
    for (let cycle = 0; cycle < 20; cycle++) {
      const batch = Array.from({ length: items.length }, () => draw());
      expect([...batch].sort()).toEqual([...items].sort());
    }
  });

  it('never repeats the last item of a cycle at the start of the next one', () => {
    const items = ['a', 'b', 'c', 'd', 'e'];
    for (const seed of [1, 7, 99, 12345, 2027]) {
      const draw = createShuffleBag(items, seeded(seed));
      let prev: string | null = null;
      for (let i = 0; i < items.length * 50; i++) {
        const v = draw();
        if (i % items.length === 0 && prev !== null) expect(v).not.toBe(prev);
        prev = v;
      }
    }
  });

  it('enforces a cross-cycle cooldown window so recent items never repeat quickly', () => {
    const items = Array.from({ length: 40 }, (_, i) => `line-${i}`);
    const draw = createShuffleBag(items, seeded(2027));
    const history: string[] = [];
    for (let i = 0; i < 400; i++) {
      const v = draw();
      const recent10 = history.slice(-10);
      expect(recent10).not.toContain(v);
      history.push(v);
    }
  });

  it('still avoids the boundary repeat when the random source always returns 0', () => {
    const items = ['x', 'y', 'z'];
    const draw = createShuffleBag(items, () => 0);
    let prev: string | null = null;
    for (let i = 0; i < 30; i++) {
      const v = draw();
      if (i % items.length === 0 && prev !== null) expect(v).not.toBe(prev);
      prev = v;
    }
  });

  it('handles two items by alternating between them', () => {
    const draw = createShuffleBag(['p', 'q'], seeded(3));
    const seq = Array.from({ length: 10 }, () => draw());
    for (let i = 1; i < seq.length; i++) expect(seq[i]).not.toBe(seq[i - 1]);
  });

  it('cycles through the full ambient list without repeats inside a cycle', () => {
    const draw = createShuffleBag(S.ambientDanmaku, seeded(2027));
    for (let cycle = 0; cycle < 3; cycle++) {
      const batch = Array.from({ length: S.ambientDanmaku.length }, () => draw());
      expect(new Set(batch).size).toBe(S.ambientDanmaku.length);
    }
  });
});

describe('createAmbientPicker', () => {
  it('separates countdown and celebrating pools, spaces built-in GIFs, and avoids quick repeats', () => {
    const picker = createAmbientPicker({
      countdownText: S.countdownDanmaku,
      celebratingText: S.ambientDanmaku,
      countdownGifs: S.ambientGifs.countdown,
      celebratingGifs: S.ambientGifs.celebrating,
    }, seeded(2027));

    const cdPicks = Array.from({ length: 50 }, () => picker.next('countdown'));
    const cdGifs = cdPicks.filter((p) => p.isGif);
    expect(cdGifs.length).toBeGreaterThanOrEqual(5);
    expect(cdGifs.length).toBeLessThanOrEqual(14);
    for (let i = 1; i < cdPicks.length; i++) {
      expect(cdPicks[i]!.isGif && cdPicks[i - 1]!.isGif).toBe(false);
    }
    const cdTextOnly = cdPicks.filter((p) => !p.isGif).map((p) => p.raw);
    expect(new Set(cdTextOnly).size).toBe(cdTextOnly.length);

    const celPicks = Array.from({ length: 60 }, () => picker.next('celebrating'));
    const celGifs = celPicks.filter((p) => p.isGif);
    expect(celGifs.length).toBeGreaterThanOrEqual(6);
    for (const g of celGifs) {
      const parsed = parseAudienceDanmaku(g.raw);
      expect(parsed.gifUrl && isBuiltInGif(parsed.gifUrl)).toBe(true);
    }
  });

  it('falls back to text without dropping when allowGif is false', () => {
    const picker = createAmbientPicker({
      countdownText: S.countdownDanmaku,
      celebratingText: S.ambientDanmaku,
      countdownGifs: S.ambientGifs.countdown,
      celebratingGifs: S.ambientGifs.celebrating,
    }, seeded(7));
    const picks = Array.from({ length: 20 }, () => picker.next('celebrating', { allowGif: false }));
    expect(picks.every((p) => !p.isGif && p.raw.length > 0)).toBe(true);
  });
});

describe('createStylePicker', () => {
  it('never repeats the same color twice in a row and varies sizes and speeds', () => {
    const picker = createStylePicker(seeded(2027));
    const colors = new Set<number>();
    const sizes = new Set<string>();
    const durations: number[] = [];
    let prevColor = -1;
    for (let i = 0; i < 60; i++) {
      const st = picker.pick({
        textLength: i % 3 === 0 ? 10 : i % 3 === 1 ? 18 : 28,
        hasGif: false,
        mobile: false,
        celebrating: true,
      });
      expect(st.colorIndex).not.toBe(prevColor);
      expect(st.colorIndex).toBeGreaterThanOrEqual(0);
      expect(st.colorIndex).toBeLessThan(DANMAKU_COLOR_COUNT);
      prevColor = st.colorIndex;
      colors.add(st.colorIndex);
      sizes.add(st.size);
      durations.push(st.durationSec);
    }
    expect(colors.size).toBe(DANMAKU_COLOR_COUNT);
    expect(sizes.size).toBe(3);
    expect(Math.max(...durations) - Math.min(...durations)).toBeGreaterThan(2.5);
  });
});

describe('lane clearance and non-overtaking math', () => {
  it('blocks overlap at the right edge and prevents faster items overtaking slower ones', () => {
    const viewport = 1200;
    const slowWin = computeLaneWindow(0, 240, viewport, 12, 44);
    // Right after spawn, right edge is not clear yet
    expect(isLaneFree(slowWin, 500, 200, viewport, 9)).toBe(false);
    // Once tail clears right edge (~2.4s), a much faster item (7s) would overtake before exitAt (12s)
    const afterTail = slowWin.tailClearAt + 50;
    expect(isLaneFree(slowWin, afterTail, 200, viewport, 7)).toBe(false);
    // safeDurationForLane slows the incoming item just enough so it never overtakes
    const adjusted = safeDurationForLane(slowWin, afterTail, 200, viewport, 7);
    expect(adjusted).not.toBeNull();
    expect(adjusted!).toBeGreaterThan(7);
    expect(isLaneFree(slowWin, afterTail, 200, viewport, adjusted!)).toBe(true);
  });
});

describe('ambientCadence', () => {
  it('ramps density from countdown to celebrating to overdrive and scales down smoothly on phones', () => {
    const cdDesk = ambientCadence('countdown', { mobile: false });
    const celDesk = ambientCadence('celebrating', { mobile: false });
    const odDesk = ambientCadence('celebrating', { mobile: false, overdrive: true });
    const celMob = ambientCadence('celebrating', { mobile: true });
    const celLow = ambientCadence('celebrating', { lowTier: true });

    expect(celDesk.maxAmbient).toBeGreaterThan(cdDesk.maxAmbient);
    expect(celDesk.minInterval).toBeLessThan(cdDesk.minInterval);
    expect(odDesk.maxAmbient).toBeGreaterThanOrEqual(celDesk.maxAmbient);
    expect(odDesk.minInterval).toBeLessThan(celDesk.minInterval);
    expect(celMob.maxAmbient).toBeLessThan(celDesk.maxAmbient);
    expect(celMob.maxGifs).toBeLessThanOrEqual(2);
    expect(celLow.maxAmbient).toBe(celMob.maxAmbient);
  });
});

interface FakeEl {
  tag: string;
  className: string;
  attrs: Record<string, string>;
  style: Record<string, string>;
  children: FakeEl[];
  textContent: string;
  offsetWidth: number;
  parent: FakeEl | null;
  animations: { onfinish?: () => void; cancel(): void }[];
  setAttribute(k: string, v: string): void;
  addEventListener(): void;
  append(...nodes: (FakeEl | string)[]): void;
  replaceChildren(...nodes: FakeEl[]): void;
  remove(): void;
  animate(): { onfinish?: () => void; cancel(): void };
  getAnimations(): { cancel(): void }[];
}

function makeFakeEl(tag: string): FakeEl {
  const el: FakeEl = {
    tag,
    className: '',
    attrs: {},
    style: {},
    children: [],
    textContent: '',
    offsetWidth: 180,
    parent: null,
    animations: [],
    setAttribute(k, v) { this.attrs[k] = v; },
    addEventListener() {},
    append(...nodes) {
      for (const n of nodes) {
        if (typeof n === 'string') { this.textContent += n; continue; }
        n.parent = this;
        this.children.push(n);
      }
    },
    replaceChildren(...nodes) {
      this.children.forEach((c) => { c.parent = null; });
      this.children = [];
      this.append(...nodes);
    },
    remove() {
      if (!this.parent) return;
      this.parent.children = this.parent.children.filter((c) => c !== this);
      this.parent = null;
    },
    animate() {
      const anim = { cancel() {} };
      this.animations.push(anim);
      return anim;
    },
    getAnimations() { return this.animations; },
  };
  return el;
}

describe('Danmaku runtime rules', () => {
  const origDoc = globalThis.document;
  const origInnerWidth = globalThis.innerWidth;

  afterEach(() => {
    Object.defineProperty(globalThis, 'document', { value: origDoc, configurable: true, writable: true });
    Object.defineProperty(globalThis, 'innerWidth', { value: origInnerWidth, configurable: true, writable: true });
  });

  function installDom(width = 1280) {
    Object.defineProperty(globalThis, 'innerWidth', { value: width, configurable: true, writable: true });
    Object.defineProperty(globalThis, 'document', {
      configurable: true,
      writable: true,
      value: {
        hidden: false,
        body: { dataset: {} },
        createElement: (tag: string) => makeFakeEl(tag),
      },
    });
  }

  it('never drops friend or own messages even when ambient lanes and caps are saturated', () => {
    installDom(390); // mobile: 6 lanes, maxAmbient 5 in countdown
    const scheduler = new Scheduler(() => 10_000);
    const dm = new Danmaku(scheduler.scope('danmaku'));
    const root = dm.el as unknown as FakeEl;

    // Fill all ambient slots in countdown
    let spawned = 0;
    for (let i = 0; i < 12; i++) {
      if (dm.addAmbient('countdown')) spawned++;
    }
    expect(spawned).toBe(5);
    expect(root.children.length).toBe(5);
    // Additional ambient is capped cleanly
    expect(dm.addAmbient('countdown')).toBe(false);

    // Friend and own messages still go through immediately and are never blocked
    dm.add('Friend says HUAT AH!', false, true);
    dm.add('My own 2027 wish!', true, false);
    expect(root.children.length).toBe(7);
    expect(root.children[5]!.className).toContain('dm--friend');
    expect(root.children[6]!.className).toContain('dm--own');
  });

  it('keeps final10 clear via paused + clear and runs crowd danmaku on after-midnight late join', () => {
    installDom(1280);
    let clock = 0;
    const scheduler = new Scheduler(() => clock);
    const dm = new Danmaku(scheduler.scope('danmaku'));
    const root = dm.el as unknown as FakeEl;

    // Simulate opening page 5 minutes after midnight
    const targetTime = Date.UTC(2026, 11, 31, 16, 0, 0);
    const afterMidnight = targetTime + 5 * 60_000;
    const bus = createEventBus();
    const sm = createStateMachine(bus, { title: 't', headline: 'h', targetTime, ytVideoId: 'v' }, { now: () => afterMidnight });
    const ambient = scheduler.scope('ambient');

    bus.on('phase:changed', ({ to }) => {
      ambient.cancel();
      dm.paused = to === 'final10';
      if (to === 'final10') dm.clear();
      else {
        dm.phase = to;
        ambient.after(0.4, () => dm.addAmbient(to));
        ambient.after(1.0, () => dm.addAmbient(to));
      }
    });

    sm.start();
    expect(sm.state.phase).toBe('celebrating');
    clock = 1500;
    scheduler.update(clock);
    expect(root.children.length).toBe(2);

    // Entering final10 clears existing messages and blocks ambient
    dm.paused = true;
    dm.clear();
    expect(root.children.length).toBe(0);
    expect(dm.addAmbient('celebrating')).toBe(false);
  });
});
