import { tone, type Voice } from './kit';

export function tick(v: Voice, sec: number): number {
  const { t } = v;
  const { osc, gain } = tone(v, sec <= 3 ? 'sawtooth' : 'triangle', t, t + 0.21);
  const base = sec <= 3 ? 880 : 520 + (10 - sec) * 35;
  osc.frequency.setValueAtTime(base, t);
  osc.frequency.exponentialRampToValueAtTime(base * 0.65, t + 0.16);
  gain.gain.setValueAtTime(0.16, t);
  gain.gain.exponentialRampToValueAtTime(0.001, t + 0.19);
  return t + 0.21;
}

export function airhorn(v: Voice): number {
  const { t } = v;
  const bursts = [{ t: 0, d: 0.12 }, { t: 0.16, d: 0.12 }, { t: 0.32, d: 0.58 }];
  const freqs = [392, 493.88, 587.33, 783.99];
  for (const b of bursts) {
    freqs.forEach((f, i) => {
      const at = t + b.t;
      const { osc, gain } = tone(v, 'sawtooth', at, at + b.d + 0.02);
      osc.frequency.setValueAtTime(f * (1 + (i - 1.5) * 0.004), at);
      osc.frequency.linearRampToValueAtTime(f * 1.015, at + b.d);
      gain.gain.setValueAtTime(0.001, at);
      gain.gain.linearRampToValueAtTime(0.065, at + 0.02);
      gain.gain.setValueAtTime(0.06, at + b.d - 0.04);
      gain.gain.exponentialRampToValueAtTime(0.001, at + b.d);
    });
  }
  return t + 0.92;
}

export function fanfare(v: Voice): number {
  const { t } = v;
  const notes = [
    { f: 523.25, t: 0.0, d: 0.18 }, { f: 659.25, t: 0.14, d: 0.18 }, { f: 783.99, t: 0.28, d: 0.18 },
    { f: 1046.5, t: 0.44, d: 0.95 }, { f: 783.99, t: 0.44, d: 0.95 }, { f: 659.25, t: 0.44, d: 0.95 },
  ];
  for (const n of notes) {
    const at = t + n.t;
    const filter = v.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(2400, at);
    filter.connect(v.out);
    const { osc, gain } = tone(v, 'sawtooth', at, at + n.d + 0.04, filter);
    osc.frequency.setValueAtTime(n.f, at);
    gain.gain.setValueAtTime(0.001, at);
    gain.gain.linearRampToValueAtTime(0.075, at + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.001, at + n.d);
  }
  return t + 1.45;
}

export function heartbeat(v: Voice): number {
  for (const offset of [0, 0.18]) {
    const at = v.t + offset;
    const { osc, gain } = tone(v, 'sine', at, at + 0.13);
    osc.frequency.setValueAtTime(58, at);
    osc.frequency.exponentialRampToValueAtTime(38, at + 0.11);
    gain.gain.setValueAtTime(0.001, at);
    gain.gain.linearRampToValueAtTime(0.34, at + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.001, at + 0.11);
  }
  return v.t + 0.31;
}
