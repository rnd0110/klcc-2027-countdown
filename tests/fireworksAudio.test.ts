import { describe, expect, it } from 'vitest';
import { collapse, rebuild } from '../src/audio/voices/collapse';
import { crackle, explosion, launch, type FireworkStyle } from '../src/audio/voices/fireworks';
import { cityImpulse, makeNoise, pyroBank, type Voice } from '../src/audio/voices/kit';

const finite = (...values: number[]) => values.forEach((x) => expect(Number.isFinite(x)).toBe(true));

/** AudioParam that rejects what a browser would throw on. */
function param() {
  const at = (value: number, time: number) => { finite(value, time); expect(time).toBeGreaterThanOrEqual(0); };
  return {
    value: 0,
    setValueAtTime: at,
    linearRampToValueAtTime: at,
    exponentialRampToValueAtTime: (value: number, time: number) => { at(value, time); expect(value).toBeGreaterThan(0); },
  };
}

function mockContext(sampleRate = 48000) {
  const started: number[] = [];
  let oscillators = 0;
  const node = () => ({ connect() {} });
  const source = () => ({
    ...node(), buffer: null, loop: false, playbackRate: param(), frequency: param(), type: '',
    start(when = 0, offset = 0) { finite(when, offset); expect(offset).toBeGreaterThanOrEqual(0); started.push(when); },
    stop(when: number) { finite(when); },
  });
  const ctx = {
    sampleRate,
    createBuffer(channels: number, length: number, rate: number) {
      const data = Array.from({ length: channels }, () => new Float32Array(length));
      return { numberOfChannels: channels, length, sampleRate: rate, duration: length / rate, getChannelData: (c: number) => data[c]! };
    },
    createBufferSource: source,
    createOscillator: () => { oscillators++; return source(); },
    createGain: () => ({ ...node(), gain: param() }),
    createBiquadFilter: () => ({ ...node(), type: '', frequency: param(), Q: param() }),
    createStereoPanner: () => ({ ...node(), pan: param() }),
  };
  return { ctx: ctx as unknown as AudioContext, started, oscillators: () => oscillators };
}

function stats(d: Float32Array) {
  let peak = 0, energy = 0, bad = 0;
  for (const x of d) {
    if (!Number.isFinite(x)) bad++;
    peak = Math.max(peak, Math.abs(x));
    energy += x * x;
  }
  return { peak, energy, bad };
}

describe('pyrotechnic buffers', () => {
  it.each([44100, 48000])('are finite, audible and within full scale at %i Hz', (rate) => {
    const { ctx } = mockContext(rate);
    const bank = pyroBank(ctx);
    expect(pyroBank(ctx)).toBe(bank);
    for (const b of [...bank.blast, ...bank.mortar, ...bank.snap, bank.fizz]) {
      const { peak, bad } = stats(b.getChannelData(0));
      expect(bad).toBe(0);
      expect(peak).toBeGreaterThan(0.5);
      expect(peak).toBeLessThanOrEqual(1);
    }
    for (const s of bank.snap) expect(s.duration).toBeLessThanOrEqual(0.0025);
    for (const b of bank.blast) {
      // the shock front is at the very start, and the tail has died away
      const d = b.getChannelData(0);
      expect(stats(d.subarray(0, rate * 0.005)).peak).toBeGreaterThan(0.6);
      expect(Math.abs(d[d.length - 1]!)).toBeLessThan(0.001);
    }
  });

  it('builds a normalised stereo city impulse with different ears', () => {
    const ir = cityImpulse(mockContext().ctx);
    expect(ir.numberOfChannels).toBe(2);
    expect(ir.duration).toBeCloseTo(3.8, 3);
    const l = stats(ir.getChannelData(0));
    const r = stats(ir.getChannelData(1));
    expect(l.bad + r.bad).toBe(0);
    expect(Math.max(l.peak, r.peak)).toBeLessThan(1);
    expect(Math.sqrt((l.energy + r.energy) / 2)).toBeCloseTo(0.55, 3);
    expect(ir.getChannelData(0)).not.toEqual(ir.getChannelData(1));
  });
});

describe('voices', () => {
  const setup = () => {
    const mock = mockContext();
    const out = mock.ctx.createGain();
    const v: Voice = { ctx: mock.ctx, ...makeNoise(mock.ctx), out, t: 1 };
    return { ...mock, v };
  };
  const styles: (FireworkStyle | undefined)[] = [undefined, 'heavy', 'crisp', 'multi', 'crackle', 'whistle'];

  it('plays every style without a single oscillator', () => {
    const { v, started, oscillators } = setup();
    for (const style of styles) {
      for (const power of [0, 0.6, 1, 2]) expect(explosion(v, power, style)).toBeGreaterThan(v.t);
      expect(launch(v, style)).toBeGreaterThan(v.t);
    }
    expect(oscillators()).toBe(0);
    expect(Math.min(...started)).toBeGreaterThanOrEqual(v.t);
  });

  it('scatters 25 to 45 crackle snaps', () => {
    for (let i = 0; i < 20; i++) {
      const { v, started } = setup();
      crackle(v);
      expect(started.length).toBeGreaterThanOrEqual(25);
      expect(started.length).toBeLessThanOrEqual(45);
    }
  });

  it('runs the collapse without tones and keeps the rebuild chime', () => {
    const { v, oscillators } = setup();
    expect(collapse(v)).toBeCloseTo(v.t + 0.12 + 5.6);
    expect(oscillators()).toBe(0);
    expect(rebuild(v)).toBeGreaterThan(v.t);
  });
});
