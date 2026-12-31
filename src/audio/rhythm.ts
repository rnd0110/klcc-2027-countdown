/** Multi-band energy that drives the light show, each value 0..1. */
export interface Bands { bass: number; mid: number; high: number; beat: number }

export const DEFAULT_BPM = 128;
/** Tempo per stage preset. The YouTube player exposes no audio, so this is what the lights follow. */
export const PRESET_BPM: Record<string, number> = {
  '3o0T4z6oT4Y': 128, TidwOi0NMI0: 128, Fpn1imb9qZg: 125, uzWj241wjvA: 130,
};
export const PHRASE_BARS = 16;
export const DROP_BAR = 12;

/**
 * A simulated festival track: 8 bars of groove, 4 bars of build-up, then a 4-bar drop.
 * `seconds` is time since the phrase began. Pure, so it is the same on every frame rate.
 */
export function festivalRhythm(seconds: number, bpm: number = DEFAULT_BPM): Bands {
  const beats = Math.max(0, seconds) * (bpm / 60);
  const f = beats % 1;
  const inBar = Math.floor(beats) % 4;
  const bar = Math.floor(beats / 4) % PHRASE_BARS;
  const kick = (1 - f) ** 3;
  const off = f >= 0.5 ? (1 - (f - 0.5) * 2) ** 2 : 0;
  const hat = (rate: number) => (1 - ((beats * rate) % 1)) ** 2;

  if (bar >= DROP_BAR) {
    return { bass: kick, mid: Math.min(1, 0.55 + 0.45 * Math.max(off, inBar % 2 ? kick : 0)), high: 0.25 + 0.75 * hat(4), beat: kick };
  }
  if (bar >= 8) {
    const p = (bar - 8 + (inBar + f) / 4) / (DROP_BAR - 8);
    // the last beat before the drop holds its breath
    const gap = bar === DROP_BAR - 1 && inBar === 3;
    const bass = gap ? 0 : kick * (0.65 - 0.45 * p);
    return { bass, mid: 0.25 + 0.7 * p, high: (0.3 + 0.7 * p) * hat(p < 0.5 ? 2 : p < 0.8 ? 4 : 8), beat: gap ? 0 : kick };
  }
  const snare = inBar % 2 ? kick : 0;
  return { bass: 0.8 * kick, mid: 0.2 + 0.45 * Math.max(off, snare), high: 0.6 * hat(2), beat: kick };
}

/** Seconds into the phrase at which the drop lands. */
export const dropOffset = (bpm: number = DEFAULT_BPM): number => (DROP_BAR * 4 * 60) / bpm;

/** Band energies from an analyser's byte spectrum. */
export function bandsFromFft(fft: Uint8Array, hzPerBin: number): Omit<Bands, 'beat'> {
  const band = (lo: number, hi: number) => {
    const a = Math.max(1, Math.floor(lo / hzPerBin));
    const b = Math.min(fft.length - 1, Math.max(a, Math.ceil(hi / hzPerBin)));
    let sum = 0;
    let peak = 0;
    for (let i = a; i <= b; i++) {
      sum += fft[i]!;
      if (fft[i]! > peak) peak = fft[i]!;
    }
    // mostly the peak: a single boom must register even in a wide band
    const v = (0.4 * (sum / (b - a + 1)) + 0.6 * peak) / 255;
    return Math.min(1, Math.max(0, (v - 0.15) / 0.7)) ** 1.4;
  };
  return { bass: band(30, 220), mid: band(220, 2500), high: band(2500, 11000) };
}
