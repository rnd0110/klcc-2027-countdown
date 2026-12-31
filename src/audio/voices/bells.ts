import { tone, type Voice } from './kit';

/** Puerta del Sol bell: E4, and G4 for the twelfth. */
export function bell(v: Voice, last: boolean): number {
  const { t } = v;
  const base = last ? 392.0 : 329.63;
  const partials = [
    { ratio: 1.0, amp: 0.26, dur: last ? 2.4 : 1.75 }, { ratio: 2.0, amp: 0.14, dur: 1.3 },
    { ratio: 2.756, amp: 0.08, dur: 0.9 }, { ratio: 4.07, amp: 0.045, dur: 0.55 },
  ];
  for (const p of partials) {
    const { osc, gain } = tone(v, 'sine', t, t + p.dur + 0.05);
    osc.frequency.setValueAtTime(base * p.ratio, t);
    gain.gain.setValueAtTime(0.001, t);
    gain.gain.linearRampToValueAtTime(p.amp, t + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0008, t + p.dur);
  }
  return t + (last ? 2.45 : 1.8);
}

/** Cuartos: the double chime that means "don't eat yet". */
export function prepChime(v: Voice): number {
  [880, 659.25].forEach((freq, i) => {
    const t = v.t + i * 0.18;
    const { osc, gain } = tone(v, 'triangle', t, t + 0.3);
    osc.frequency.setValueAtTime(freq, t);
    gain.gain.setValueAtTime(0.001, t);
    gain.gain.linearRampToValueAtTime(0.11, t + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.28);
  });
  return v.t + 0.5;
}
