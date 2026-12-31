/** Shared plumbing for voices: an AudioContext, noise buffers and a destination bus. */
export interface Voice { ctx: AudioContext; noise: AudioBuffer; pink: AudioBuffer; brown: AudioBuffer; out: AudioNode; t: number }

export function tone(v: Voice, type: OscillatorType, start: number, stop: number, out: AudioNode = v.out) {
  const osc = v.ctx.createOscillator();
  const gain = v.ctx.createGain();
  osc.type = type;
  osc.connect(gain);
  gain.connect(out);
  osc.start(start);
  osc.stop(stop);
  return { osc, gain };
}

export function noiseThrough(v: Voice, type: BiquadFilterType, start: number, stop: number, offset = 0, buffer = v.noise, out: AudioNode = v.out) {
  const src = v.ctx.createBufferSource();
  src.buffer = buffer;
  src.loop = stop - start + offset > 1.5;
  const filter = v.ctx.createBiquadFilter();
  filter.type = type;
  const gain = v.ctx.createGain();
  src.connect(filter);
  filter.connect(gain);
  gain.connect(out);
  src.start(start, offset);
  src.stop(stop);
  return { src, filter, gain };
}

/** White, pink (-3dB/oct) and brown (-6dB/oct) noise, two seconds each. */
export function makeNoise(ctx: BaseAudioContext): Pick<Voice, 'noise' | 'pink' | 'brown'> {
  const length = ctx.sampleRate * 2;
  const make = () => ctx.createBuffer(1, length, ctx.sampleRate);
  const noise = make();
  const pink = make();
  const brown = make();
  const w = noise.getChannelData(0);
  const p = pink.getChannelData(0);
  const b = brown.getChannelData(0);
  let b0 = 0, b1 = 0, b2 = 0, last = 0;
  for (let i = 0; i < length; i++) {
    const x = Math.random() * 2 - 1;
    w[i] = x;
    b0 = 0.99765 * b0 + x * 0.099046;
    b1 = 0.963 * b1 + x * 0.2965164;
    b2 = 0.57 * b2 + x * 1.0526913;
    p[i] = (b0 + b1 + b2 + x * 0.1848) * 0.2;
    last = (last + 0.02 * x) / 1.02;
    b[i] = last * 3.5;
  }
  return { noise, pink, brown };
}

/** Pre-computed pyrotechnic one-shots. Everything is synthesised; no assets. */
export interface PyroBank { blast: AudioBuffer[]; mortar: AudioBuffer[]; snap: AudioBuffer[]; fizz: AudioBuffer }

const banks = new WeakMap<BaseAudioContext, PyroBank>();
const rand = (a: number, b: number) => a + Math.random() * (b - a);
const white = () => Math.random() * 2 - 1;
/** Coefficient of a one-pole low-pass. */
const pole = (hz: number, rate: number) => 1 - Math.exp((-2 * Math.PI * hz) / rate);

function peakOf(d: Float32Array): number {
  let peak = 0;
  for (const x of d) peak = Math.max(peak, Math.abs(x));
  return peak;
}

function scale(d: Float32Array, k: number): void {
  for (let i = 0; i < d.length; i++) d[i]! *= k;
}

/** Removes DC, fades the last `fade` seconds to zero and normalises the peak. */
function finish(d: Float32Array, rate: number, peak: number, fade: number): void {
  const r = Math.exp((-2 * Math.PI * 18) / rate);
  let px = 0, py = 0;
  for (let i = 0; i < d.length; i++) {
    const x = d[i]!;
    py = x - px + r * py;
    px = x;
    d[i] = py;
  }
  const n = Math.min(d.length, Math.floor(fade * rate));
  for (let i = 0; i < n; i++) d[d.length - 1 - i]! *= i / n;
  const max = peakOf(d);
  if (max > 0) scale(d, peak / max);
}

function mono(ctx: BaseAudioContext, seconds: number): [AudioBuffer, Float32Array] {
  const buffer = ctx.createBuffer(1, Math.floor(ctx.sampleRate * seconds), ctx.sampleRate);
  return [buffer, buffer.getChannelData(0)];
}

/**
 * Aerial shell detonation: a Friedlander blast wave (instant rise, exponential fall into a
 * negative phase) plus its ground echo, the ragged tear of burning powder, and a heavy
 * air-pressure thump made of band-limited noise, so there is no pitch to hear.
 */
function blast(ctx: BaseAudioContext): AudioBuffer {
  const rate = ctx.sampleRate;
  const [buffer, d] = mono(ctx, 0.9);
  const positive = rand(0.0028, 0.0058);
  const decay = rand(1.1, 1.8);
  const rise = 0.00025;
  const echoAt = rand(0.0045, 0.011);
  const wave = (t: number) => (t < 0 ? 0 : Math.min(1, t / rise) * (1 - t / positive) * Math.exp((-decay * t) / positive));

  const tearTau = rand(0.009, 0.016);
  let grain = 1, left = 0, smooth = 0;
  for (let i = 0; i < d.length; i++) {
    const t = i / rate;
    if (left-- <= 0) {
      left = Math.floor(rand(0.0004, 0.0022) * rate);
      grain = rand(0.15, 1.6);
    }
    smooth += pole(7000, rate) * (white() - smooth);
    const x = smooth * grain * 2.4;
    const clipped = x > 0 ? Math.tanh(x * 1.8) : 0.55 * Math.tanh(x);
    const tear = clipped * Math.exp(-t / tearTau) * Math.min(1, t / 0.0006);
    d[i] = wave(t) + 0.45 * wave(t - echoAt) + 0.7 * tear;
  }

  const air = new Float32Array(d.length);
  const top = pole(rand(75, 95), rate);
  const floor = pole(28, rate);
  const tau = rand(0.13, 0.22);
  let a = 0, b = 0, c = 0;
  for (let i = 0; i < air.length; i++) {
    const t = i / rate;
    a += top * (white() - a);
    b += top * (a - b);
    c += floor * (b - c);
    air[i] = (b - c) * Math.min(1, t / 0.006) * Math.exp(-t / tau);
  }
  const thump = 0.85 / (peakOf(air) || 1);
  for (let i = 0; i < d.length; i++) d[i] = Math.tanh(1.25 * (d[i]! + thump * air[i]!));
  finish(d, rate, 0.95, 0.08);
  return buffer;
}

/** Lift charge in a mortar tube: two damped cycles of cavity "thoom" and a muffled puff of air. */
function mortar(ctx: BaseAudioContext): AudioBuffer {
  const rate = ctx.sampleRate;
  const [buffer, d] = mono(ctx, 0.2);
  const f = rand(72, 102);
  const low = pole(380, rate);
  const high = pole(120, rate);
  let a = 0, b = 0, c = 0;
  for (let i = 0; i < d.length; i++) {
    const t = i / rate;
    a += low * (white() - a);
    b += low * (a - b);
    c += high * (b - c);
    const cavity = Math.sin(2 * Math.PI * f * t * (1 - 0.6 * t)) * Math.exp(-t / 0.026);
    const puff = (b - c) * 3.2 * Math.exp(-t / 0.032);
    const pop = white() * 0.35 * Math.exp(-t / 0.0018);
    d[i] = Math.tanh(cavity + puff + pop) * Math.min(1, t / 0.0015);
  }
  finish(d, rate, 0.92, 0.04);
  return buffer;
}

/** One bone-dry report of a crackle star: a 1–2.5ms burst with its peak right at the front. */
function snap(ctx: BaseAudioContext): AudioBuffer {
  const rate = ctx.sampleRate;
  const [buffer, d] = mono(ctx, rand(0.0012, 0.0025));
  const tau = rand(0.00018, 0.00045);
  let prev = 0;
  for (let i = 0; i < d.length; i++) {
    const t = i / rate;
    const x = white();
    d[i] = ((x - 0.7 * prev) * 0.6 + (t < 0.00012 ? 1 : 0) - (t >= 0.00012 && t < 0.0003 ? 0.45 : 0)) * Math.exp(-t / tau);
    prev = x;
  }
  const n = Math.floor(d.length / 4);
  for (let i = 0; i < n; i++) d[d.length - 1 - i]! *= i / n;
  scale(d, 0.95 / (peakOf(d) || 1));
  return buffer;
}

/** Sputtering burn of the climbing shell's tail. */
function fizz(ctx: BaseAudioContext): AudioBuffer {
  const rate = ctx.sampleRate;
  const [buffer, d] = mono(ctx, 0.75);
  let grain = 0, left = 0;
  for (let i = 0; i < d.length; i++) {
    if (left-- <= 0) {
      left = Math.floor(rand(0.001, 0.007) * rate);
      grain = Math.random() ** 2.5;
    }
    d[i] = white() * grain;
  }
  finish(d, rate, 0.9, 0.2);
  return buffer;
}

/** Built once per context (the engine calls this on unlock). */
export function pyroBank(ctx: BaseAudioContext): PyroBank {
  let bank = banks.get(ctx);
  if (!bank) {
    const many = (n: number, make: (c: BaseAudioContext) => AudioBuffer) => Array.from({ length: n }, () => make(ctx));
    bank = { blast: many(4, blast), mortar: many(3, mortar), snap: many(8, snap), fizz: fizz(ctx) };
    banks.set(ctx, bank);
  }
  return bank;
}

export const pick = <T>(list: readonly T[]): T => list[Math.floor(Math.random() * list.length)]!;

/** Plays a pre-computed one-shot at a given level and speed. */
export function shot(v: Voice, buffer: AudioBuffer, at: number, level: number, rate = 1, out: AudioNode = v.out) {
  const src = v.ctx.createBufferSource();
  src.buffer = buffer;
  src.playbackRate.value = rate;
  const gain = v.ctx.createGain();
  gain.gain.value = level;
  src.connect(gain);
  gain.connect(out);
  src.start(at);
  return { src, gain };
}

/**
 * Stereo impulse response of an open-air park ringed by glass towers: staggered slap-backs that
 * reach each ear at different times, then a rolling tail that darkens into the night sky.
 * Energy-normalised here, so the convolver must run with `normalize = false`.
 */
export function cityImpulse(ctx: BaseAudioContext, seconds = 3.8): AudioBuffer {
  const rate = ctx.sampleRate;
  const length = Math.floor(rate * seconds);
  const ir = ctx.createBuffer(2, length, rate);
  // [seconds, amplitude] per ear
  const reflections = [
    [[0.047, 0.62], [0.109, 0.44], [0.173, 0.5], [0.268, 0.3], [0.391, 0.34], [0.522, 0.2], [0.648, 0.14]],
    [[0.063, 0.55], [0.131, 0.5], [0.214, 0.36], [0.309, 0.38], [0.447, 0.24], [0.576, 0.22], [0.631, 0.12]],
  ] as const;
  let energy = 0;
  for (let ch = 0; ch < 2; ch++) {
    const d = ir.getChannelData(ch);
    let a = 0, b = 0, swell = 1, target = 1, k = 0;
    for (let i = 0; i < length; i++) {
      const t = i / rate;
      if (i % 256 === 0) {
        k = pole(220 + 5300 * Math.exp(-t * 2.6), rate);
        if (i % 4096 === 0) target = rand(0.55, 1.45);
      }
      swell += 0.0006 * (target - swell);
      a += k * (white() - a);
      b += k * (a - b);
      // the darker the noise gets the quieter it is, so lift it back up as the cutoff falls
      const lift = 1 + 1.8 * (1 - Math.exp(-t * 1.5));
      const env = 0.75 * Math.exp(-t * 2.6) + 0.25 * Math.exp(-t * 1.2);
      d[i] = b * lift * env * swell * Math.min(1, t / 0.09) * 0.5;
    }
    for (const [at, amp] of reflections[ch]!) {
      const start = Math.floor((at + rand(-0.003, 0.003)) * rate);
      const soft = pole(9000 - at * 11000, rate);
      let low = 0;
      for (let i = 0; i < rate * 0.014 && start + i < length; i++) {
        low += soft * (white() - low);
        d[start + i]! += low * amp * Math.exp(-i / (rate * 0.0028));
      }
    }
    const fade = Math.floor(rate * 0.3);
    for (let i = 0; i < fade && i < length; i++) d[length - 1 - i]! *= i / fade;
    for (const x of d) energy += x * x;
  }
  const norm = 0.55 / Math.sqrt(energy / 2 || 1);
  for (let ch = 0; ch < 2; ch++) scale(ir.getChannelData(ch), norm);
  return ir;
}
