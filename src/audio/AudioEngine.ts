import { Edm } from './edm';
import { bandsFromFft, type Bands } from './rhythm';
import { cityImpulse, makeNoise, pyroBank, type Voice } from './voices/kit';
import * as fw from './voices/fireworks';
import * as cer from './voices/ceremony';
import * as col from './voices/collapse';
import * as bells from './voices/bells';

export type SfxName = 'launch' | 'explosion' | 'crackle' | 'tick' | 'airhorn' | 'fanfare' | 'collapse' | 'bell' | 'prepChime' | 'heartbeat' | 'rebuild';
export interface PlayOpts { power?: number; sec?: number; last?: boolean; pan?: number; at?: number; distance?: number; style?: fw.FireworkStyle }

const MAX = { explosion: 10, launch: 6 } as const;

interface Graph {
  ctx: AudioContext; buffers: Pick<Voice, 'noise' | 'pink' | 'brown'>; master: GainNode; analyser: AnalyserNode;
  sfx: GainNode; bell: GainNode; edm: GainNode; reverb: GainNode;
}

export class AudioEngine {
  private g: Graph | null = null;
  private edmLoop: Edm | null = null;
  private fftData = new Uint8Array(256);
  private live: { explosion: { end: number; power: number; gain: GainNode }[]; launch: number[] } = { explosion: [], launch: [] };
  muted = false;
  /** While grapes run, explosions sit 5dB under so the bells are heard. */
  bellPriority = false;
  onState: () => void = () => {};
  onBeat: (step: number, kick: boolean) => void = () => {};

  get unlocked(): boolean { return this.g !== null && this.g.ctx.state === 'running'; }
  get edmPlaying(): boolean { return this.edmLoop?.playing ?? false; }
  /** AudioContext seconds; 0 while locked. */
  get now(): number { return this.unlocked ? Math.max(this.g!.ctx.currentTime, 0.001) : 0; }

  /** Must be called from inside a user gesture. */
  async unlock(): Promise<void> {
    if (!this.g) {
      if (typeof AudioContext === 'undefined') return;
      const ctx = new AudioContext();
      const buffers = makeNoise(ctx);
      pyroBank(ctx);
      const master = ctx.createGain();
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -14;
      comp.ratio.value = 6;
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 512;
      analyser.smoothingTimeConstant = 0.55;
      master.connect(comp);
      comp.connect(analyser);
      analyser.connect(ctx.destination);
      const bus = () => { const n = ctx.createGain(); n.connect(master); return n; };
      // outdoor urban-canyon reverb for the pyrotechnics
      const reverb = ctx.createGain();
      const convolver = ctx.createConvolver();
      // the impulse is already energy-normalised; must be set before the buffer
      convolver.normalize = false;
      convolver.buffer = cityImpulse(ctx);
      const wet = ctx.createGain();
      wet.gain.value = 0.55;
      reverb.connect(convolver);
      convolver.connect(wet);
      wet.connect(master);
      this.g = { ctx, buffers, master, analyser, reverb, sfx: bus(), bell: bus(), edm: bus() };
      master.gain.value = this.muted ? 0 : 1;
      this.edmLoop = new Edm((t) => this.voice(this.g!.edm, t), (s, k) => this.onBeat(s, k));
    }
    if (this.g.ctx.state === 'suspended') await this.g.ctx.resume().catch(() => {});
    this.onState();
  }

  private voice(out: AudioNode, t: number): Voice {
    return { ctx: this.g!.ctx, ...this.g!.buffers, out, t };
  }

  /**
   * Builds the input node of one pyrotechnic sound: distance rolloff and stereo position, then a
   * dry path to the effects bus and a send into the city reverb (wetter when farther away).
   */
  private outdoors(pan: number, distance: number, level = 1): GainNode {
    const g = this.g!;
    const input = g.ctx.createGain();
    input.gain.value = level;
    const air = g.ctx.createBiquadFilter();
    air.type = 'lowpass';
    air.frequency.value = 16000 * 0.22 ** distance;
    air.Q.value = 0.5;
    const place = g.ctx.createStereoPanner();
    place.pan.value = Math.max(-1, Math.min(1, pan));
    const send = g.ctx.createGain();
    send.gain.value = 0.35 + 0.4 * distance;
    input.connect(air);
    air.connect(place);
    place.connect(g.sfx);
    place.connect(send);
    send.connect(g.reverb);
    return input;
  }

  play(name: SfxName, opts: PlayOpts = {}): void {
    const g = this.g;
    if (!g || g.ctx.state !== 'running') return;
    const t = Math.max(g.ctx.currentTime, opts.at ?? 0);
    const pan = opts.pan ?? 0;
    const distance = opts.distance ?? 0;
    const open = () => this.voice(this.outdoors(pan, distance), t);
    let out: AudioNode = name === 'bell' || name === 'prepChime' ? g.bell : g.sfx;
    if (pan && name !== 'explosion' && name !== 'launch' && name !== 'crackle') {
      const panner = g.ctx.createStereoPanner();
      panner.pan.value = Math.max(-1, Math.min(1, pan));
      panner.connect(out);
      out = panner;
    }
    switch (name) {
      case 'explosion': {
        const power = opts.power ?? 1;
        const live = this.live.explosion.filter((e) => e.end > g.ctx.currentTime);
        this.live.explosion = live;
        if (live.length >= MAX.explosion) {
          const quietest = live.reduce((a, b) => (b.power < a.power ? b : a));
          if (quietest.power >= power) return;
          quietest.gain.gain.setTargetAtTime(0, g.ctx.currentTime, 0.02);
          live.splice(live.indexOf(quietest), 1);
        }
        const gain = this.outdoors(pan, distance, this.bellPriority ? 0.56 : 1);
        live.push({ end: fw.explosion(this.voice(gain, t), power, opts.style), power, gain });
        return;
      }
      case 'launch':
        this.live.launch = this.live.launch.filter((end) => end > g.ctx.currentTime);
        if (this.live.launch.length >= MAX.launch) return;
        this.live.launch.push(fw.launch(open(), opts.style));
        return;
      case 'crackle': fw.crackle(open()); return;
      case 'tick': cer.tick(this.voice(out, t), opts.sec ?? 10); return;
      case 'airhorn': cer.airhorn(this.voice(out, t)); return;
      case 'fanfare': cer.fanfare(this.voice(out, t)); return;
      case 'heartbeat': cer.heartbeat(this.voice(out, t)); return;
      case 'collapse': col.collapse(open()); return;
      case 'rebuild': col.rebuild(this.voice(out, t)); return;
      case 'bell': bells.bell(this.voice(out, t), opts.last ?? false); return;
      case 'prepChime': bells.prepChime(this.voice(out, t)); return;
    }
  }

  /** Drops every bell already scheduled. */
  cancelBells(): void {
    const g = this.g;
    if (!g) return;
    g.bell.disconnect();
    g.bell = g.ctx.createGain();
    g.bell.connect(g.master);
  }

  /** Muting ramps the master rather than refusing to play, so schedules stay aligned. */
  setMuted(m: boolean): void {
    this.muted = m;
    if (this.g) this.g.master.gain.setTargetAtTime(m ? 0 : 1, this.g.ctx.currentTime, 0.012);
    this.onState();
  }

  startEdm(): void {
    if (!this.g) return;
    this.edmLoop!.start(this.g.ctx.currentTime);
    this.onState();
  }
  stopEdm(): void {
    this.edmLoop?.stop();
    this.onState();
  }

  duck(db: number, seconds: number): void {
    const g = this.g;
    if (!g) return;
    const now = g.ctx.currentTime;
    const p = g.edm.gain;
    p.cancelScheduledValues(now);
    p.setTargetAtTime(10 ** (-Math.abs(db) / 20), now, 0.05);
    p.setTargetAtTime(1, now + seconds, 0.3);
  }

  /** Live energy of everything we synthesise (booms, bells, heartbeat, EDM), else null. */
  bands(): Omit<Bands, 'beat'> | null {
    if (!this.g || !this.unlocked || this.muted) return null;
    this.g.analyser.getByteFrequencyData(this.fftData);
    return bandsFromFft(this.fftData, this.g.ctx.sampleRate / this.g.analyser.fftSize);
  }

  /** Byte frequency data while our own synth is playing, else null. */
  fft(): Uint8Array | null {
    if (!this.g || !this.edmPlaying || this.muted) return null;
    this.g.analyser.getByteFrequencyData(this.fftData);
    return this.fftData;
  }
}
