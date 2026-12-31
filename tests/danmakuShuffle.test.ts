import { describe, expect, it } from 'vitest';
import { S } from '../src/content/strings';
import { createShuffleBag, parseDanmakuContent } from '../src/features/Danmaku';

const EMOJI = /\p{Extended_Pictographic}|\p{Emoji_Presentation}|\u200d|\ufe0f/u;

/** Small seeded PRNG so the shuffle tests are deterministic. */
function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

describe('S.ambientDanmaku', () => {
  it('has at least 90 entries', () => {
    expect(S.ambientDanmaku.length).toBeGreaterThanOrEqual(90);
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
