import { noiseThrough, pick, pyroBank, shot, type Voice } from './kit';

export type FireworkStyle = 'heavy' | 'crisp' | 'multi' | 'crackle' | 'whistle';

const rand = (a: number, b: number) => a + Math.random() * (b - a);

/** Bigger shells are more often the deep ones; nothing repeats the same way twice. */
function autoStyle(power: number): FireworkStyle {
  const r = Math.random();
  if (power >= 1.15) return r < 0.65 ? 'heavy' : 'multi';
  if (power <= 0.75) return r < 0.75 ? 'crisp' : 'multi';
  return r < 0.35 ? 'heavy' : r < 0.75 ? 'crisp' : 'multi';
}

/** Mortar tube "thoom" and a short, ragged fizz as the shell leaves. */
export function launch(v: Voice, style?: FireworkStyle): number {
  const { t } = v;
  const bank = pyroBank(v.ctx);
  shot(v, pick(bank.mortar), t, 0.55, rand(0.88, 1.12));

  const len = rand(0.4, 0.7);
  const hiss = noiseThrough(v, 'highpass', t + 0.03, t + 0.03 + len, rand(0, 0.05), bank.fizz);
  hiss.filter.frequency.value = rand(1300, 2100);
  hiss.gain.gain.setValueAtTime(0.001, t + 0.03);
  hiss.gain.gain.linearRampToValueAtTime(0.07, t + 0.08);
  hiss.gain.gain.exponentialRampToValueAtTime(0.001, t + 0.03 + len);

  if (style !== 'whistle') return t + 0.03 + len;
  // a real whistle composition is shrill, breathy and wavering: very narrow noise, not an oscillator
  const whistle = noiseThrough(v, 'bandpass', t + 0.1, t + 1.3, Math.random(), v.noise);
  whistle.filter.Q.value = 35;
  whistle.filter.frequency.setValueAtTime(rand(2500, 3000), t + 0.1);
  whistle.filter.frequency.exponentialRampToValueAtTime(rand(1800, 2200), t + 1.25);
  whistle.gain.gain.setValueAtTime(0.001, t + 0.1);
  whistle.gain.gain.linearRampToValueAtTime(0.4, t + 0.3);
  whistle.gain.gain.exponentialRampToValueAtTime(0.001, t + 1.28);
  return t + 1.3;
}

export function explosion(v: Voice, power: number, style: FireworkStyle = autoStyle(power)): number {
  const { t, ctx } = v;
  const bank = pyroBank(ctx);
  const level = Math.max(0.2, Math.min(power, 1.4));
  const heavy = style === 'heavy';

  // 1. blast wave: heavier shells play slower and therefore deeper
  const rate = heavy ? rand(0.82, 0.95) : style === 'multi' ? rand(0.95, 1.1) : rand(1, 1.18);
  shot(v, pick(bank.blast), t, 0.68 * level, rate);

  // 2. supersonic air crack
  const crack = noiseThrough(v, 'highpass', t, t + 0.03, Math.random(), v.noise);
  crack.filter.frequency.value = rand(2200, 3200);
  crack.gain.gain.setValueAtTime((heavy ? 0.22 : 0.36) * level, t);
  crack.gain.gain.exponentialRampToValueAtTime(0.001, t + rand(0.006, 0.014));

  // 3. chest pressure: very low noise, no pitch
  const subLen = heavy ? 0.9 : 0.5;
  const sub = noiseThrough(v, 'lowpass', t, t + subLen, Math.random(), v.brown);
  sub.filter.frequency.value = 90;
  sub.gain.gain.setValueAtTime(0.001, t);
  sub.gain.gain.linearRampToValueAtTime((heavy ? 1.5 : 0.8) * level, t + 0.012);
  sub.gain.gain.exponentialRampToValueAtTime(0.001, t + subLen);

  // 4. thunder rolling back off the city, swelling and fading at random
  const tail = heavy ? rand(2.1, 2.5) : style === 'crisp' ? rand(1.2, 1.6) : rand(1.7, 2.1);
  const roll = noiseThrough(v, 'lowpass', t + 0.02, t + tail, Math.random(), v.brown);
  roll.filter.frequency.setValueAtTime(350, t + 0.02);
  roll.filter.frequency.exponentialRampToValueAtTime(65, t + tail);
  const g = roll.gain.gain;
  g.setValueAtTime(0.001, t + 0.02);
  g.linearRampToValueAtTime(0.8 * level, t + 0.06);
  const steps = 7;
  for (let i = 1; i < steps; i++) {
    g.linearRampToValueAtTime(0.8 * level * (1 - i / steps) ** 1.4 * rand(0.45, 1.5), t + 0.06 + ((tail - 0.1) * i) / steps);
  }
  g.linearRampToValueAtTime(0.001, t + tail);
  let end = t + tail;

  // 5. secondary breaks, high up and spread across the sky
  if (style === 'multi') {
    const count = 3 + Math.floor(Math.random() * 3);
    let at = t + rand(0.35, 0.45);
    for (let i = 0; i < count; i++) {
      const pan = ctx.createStereoPanner();
      pan.pan.value = (i % 2 ? 1 : -1) * rand(0.35, 0.9);
      pan.connect(v.out);
      shot(v, pick(bank.blast), at, rand(0.16, 0.3) * level, rand(1.5, 2.2), pan);
      shot(v, pick(bank.snap), at, 0.2 * level, rand(0.7, 1), pan);
      end = Math.max(end, at + 0.6);
      at += rand(0.05, 0.11);
    }
  }
  if (style === 'crackle') end = Math.max(end, crackle({ ...v, t: t + rand(0.2, 0.35) }));
  return end;
}

/** A cloud of dry snaps, bunched in clumps the way burning crackle stars go off. */
export function crackle(v: Voice): number {
  const { t, ctx } = v;
  const bank = pyroBank(ctx);
  const count = 25 + Math.floor(Math.random() * 21);
  const spread = rand(0.6, 1.3);
  const lanes = [-0.85, -0.55, -0.25, 0, 0.25, 0.55, 0.85].map((x) => {
    const pan = ctx.createStereoPanner();
    pan.pan.value = x;
    pan.connect(v.out);
    return pan;
  });
  const clumps = Array.from({ length: 5 + Math.floor(Math.random() * 4) }, () => Math.random() ** 1.4 * spread);
  let end = t;
  for (let i = 0; i < count; i++) {
    const at = t + pick(clumps) + Math.random() * 0.07;
    shot(v, pick(bank.snap), at, 0.07 + Math.random() ** 2 * 0.35, rand(0.65, 1.25), pick(lanes));
    end = Math.max(end, at + 0.005);
  }
  return end;
}
