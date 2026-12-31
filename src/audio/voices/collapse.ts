import { noiseThrough, pick, pyroBank, shot, tone, type Voice } from './kit';

/** Demolition blasts and grinding rock and steel over a 5.5s rumble in three swells. */
export function collapse(v: Voice): number {
  const t = v.t + 0.12; // the 120ms of silence before the snap
  const n = noiseThrough(v, 'lowpass', t, t + 5.6);
  n.filter.frequency.setValueAtTime(340, t);
  n.filter.frequency.exponentialRampToValueAtTime(55, t + 1.9);
  n.filter.frequency.setValueAtTime(260, t + 2);
  n.filter.frequency.exponentialRampToValueAtTime(70, t + 3.6);
  n.filter.frequency.setValueAtTime(420, t + 5);
  n.filter.frequency.exponentialRampToValueAtTime(45, t + 5.5);
  const g = n.gain.gain;
  g.setValueAtTime(0.01, t);
  g.linearRampToValueAtTime(0.42, t + 0.12);
  g.exponentialRampToValueAtTime(0.05, t + 1.95);
  g.linearRampToValueAtTime(0.34, t + 2.3);
  g.exponentialRampToValueAtTime(0.06, t + 4.6);
  g.linearRampToValueAtTime(0.46, t + 5.1);
  g.exponentialRampToValueAtTime(0.001, t + 5.5);

  // steel and concrete grinding: band-passed noise that judders at random
  const grind = noiseThrough(v, 'bandpass', t, t + 5.4, Math.random(), v.pink);
  grind.filter.Q.value = 1.8;
  grind.filter.frequency.setValueAtTime(520, t);
  grind.filter.frequency.exponentialRampToValueAtTime(190, t + 5.3);
  grind.gain.gain.setValueAtTime(0.001, t);
  for (let at = 0.08; at < 5.2; at += 0.05 + Math.random() * 0.1) {
    grind.gain.gain.linearRampToValueAtTime(0.03 + Math.random() ** 2 * 0.3, t + at);
  }
  grind.gain.gain.linearRampToValueAtTime(0.001, t + 5.35);

  // demolition charges in three stages, then falling debris
  const bank = pyroBank(v.ctx);
  for (const [at, level] of [[0, 0.6], [0.22, 0.35], [2.2, 0.5], [2.55, 0.3], [4.55, 0.4], [4.95, 0.65]] as const) {
    shot(v, pick(bank.blast), t + at, level, 0.55 + Math.random() * 0.25);
  }
  for (let i = 0; i < 40; i++) {
    shot(v, pick(bank.snap), t + Math.random() * 5.2, 0.04 + Math.random() * 0.14, 0.2 + Math.random() * 0.35);
  }
  return t + 5.6;
}

export function rebuild(v: Voice): number {
  const { t } = v;
  const n = noiseThrough(v, 'bandpass', t, t + 3.3);
  n.filter.Q.value = 2.5;
  n.filter.frequency.setValueAtTime(180, t);
  n.filter.frequency.exponentialRampToValueAtTime(3200, t + 3);
  n.gain.gain.setValueAtTime(0.001, t);
  n.gain.gain.linearRampToValueAtTime(0.12, t + 2.6);
  n.gain.gain.exponentialRampToValueAtTime(0.001, t + 3.2);
  // G5 chime as the bridge locks
  for (const [ratio, amp] of [[1, 0.2], [2, 0.08], [2.756, 0.04]] as const) {
    const at = t + 3.2;
    const { osc, gain } = tone(v, 'sine', at, at + 1.5);
    osc.frequency.value = 783.99 * ratio;
    gain.gain.setValueAtTime(0.001, at);
    gain.gain.linearRampToValueAtTime(amp, at + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0008, at + 1.4);
  }
  return t + 4.7;
}
