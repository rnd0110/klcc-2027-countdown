import { describe, expect, it } from 'vitest';
import { bandsFromFft, dropOffset, festivalRhythm, PRESET_BPM } from '../src/audio/rhythm';
import { S } from '../src/content/strings';

describe('festival rhythm', () => {
  it('has a tempo for every stage preset', () => {
    for (const [id] of S.ytPresets) expect(PRESET_BPM[id], id).toBeGreaterThan(100);
  });

  it('stays within 0..1 across a whole phrase', () => {
    for (let t = 0; t < 40; t += 0.013) {
      for (const v of Object.values(festivalRhythm(t, 128))) {
        expect(v).toBeGreaterThanOrEqual(0);
        expect(v).toBeLessThanOrEqual(1);
      }
    }
  });

  it('kicks on the beat and drops after the build', () => {
    const beat = 60 / 128;
    expect(festivalRhythm(0, 128).bass).toBeGreaterThan(0.7);
    expect(festivalRhythm(beat * 0.95, 128).bass).toBeLessThan(0.05);
    // the last beat of the build is silent, then the drop hits at full
    expect(festivalRhythm(dropOffset(128) - beat + 0.001, 128).bass).toBe(0);
    expect(festivalRhythm(dropOffset(128) + 0.001, 128).bass).toBeGreaterThan(0.95);
  });

  it('separates a low boom from a hiss', () => {
    const hz = 48_000 / 512;
    const low = new Uint8Array(256);
    low[1] = 255;
    const hiss = new Uint8Array(256).fill(0);
    hiss.fill(255, 40, 100);
    expect(bandsFromFft(low, hz).bass).toBeGreaterThan(0.5);
    expect(bandsFromFft(low, hz).high).toBe(0);
    expect(bandsFromFft(hiss, hz).high).toBeGreaterThan(0.9);
    expect(bandsFromFft(hiss, hz).bass).toBe(0);
  });
});
