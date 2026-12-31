import { describe, expect, it } from 'vitest';
import { decodePartyCode, encodePartyCode } from '../src/core/partyCode';
import { loadPrefs, LEGACY_KEY } from '../src/core/prefs';

const cfg = { title: '2027 KLCC 跨年狂歡倒數', headline: '新年快樂', targetTime: 1798732800000, ytVideoId: '3o0T4z6oT4Y' };
// how the prototype built its codes
const legacy = (o: object) => btoa(unescape(encodeURIComponent(JSON.stringify(o))));

describe('partyCode', () => {
  it('is byte-compatible with the prototype', () => {
    const old = legacy({ t: cfg.title, h: cfg.headline, ts: cfg.targetTime, yt: cfg.ytVideoId });
    expect(encodePartyCode(cfg)).toBe(old);
    expect(decodePartyCode(old)).toEqual(cfg);
  });

  it('treats input as untrusted', () => {
    expect(decodePartyCode('not base64 !!')).toBeNull();
    expect(decodePartyCode(legacy({ t: 5, ts: 'x', yt: '"><img>' }))).toBeNull();
    expect(decodePartyCode(legacy({ t: 'a'.repeat(99) }))?.title).toHaveLength(28);
  });

  it('imports title and headline from the prototype prefs', () => {
    const p = loadPrefs({
      getItem: (k) => (k === LEGACY_KEY ? JSON.stringify({ title: 'Old', headline: 'Yo', targetTime: 1 }) : null),
      setItem: () => {},
    });
    expect([p.title, p.headline]).toEqual(['Old', 'Yo']);
    expect(p.targetTime).toBe(new Date(2027, 0, 1).getTime());
  });
});
