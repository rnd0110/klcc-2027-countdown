import { noiseThrough, tone, type Voice } from './voices/kit';

export const STEP_SECONDS = 60 / 130 / 2;
const BASS = [130.81, 130.81, 155.56, 174.61, 196.0, 174.61, 155.56, 146.83];
const LOOK_AHEAD = 0.12;

/** 8-step 130 BPM loop scheduled ahead on AudioContext time. */
export class Edm {
  private timer: ReturnType<typeof setInterval> | null = null;
  private step = 0;
  private nextAt = 0;
  private queue: { at: number; step: number; kick: boolean }[] = [];

  constructor(private voice: (t: number) => Voice, private onBeat: (step: number, kick: boolean) => void) {}

  get playing(): boolean { return this.timer !== null; }

  start(now: number): void {
    if (this.timer !== null) return;
    this.step = 0;
    this.nextAt = now + 0.05;
    this.queue = [];
    this.timer = setInterval(() => this.pump(), 25);
  }

  stop(): void {
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
    this.queue = [];
  }

  private pump(): void {
    const now = this.voice(0).ctx.currentTime;
    if (this.nextAt < now - 0.5) this.nextAt = now; // resume after a stall without a burst of notes
    while (this.nextAt < now + LOOK_AHEAD) {
      this.play(this.voice(this.nextAt), this.step % 8);
      this.queue.push({ at: this.nextAt, step: this.step % 8, kick: this.step % 2 === 0 });
      this.nextAt += STEP_SECONDS;
      this.step++;
    }
    while (this.queue.length && this.queue[0]!.at <= now) {
      const b = this.queue.shift()!;
      this.onBeat(b.step, b.kick);
    }
  }

  private play(v: Voice, step: number): void {
    const { t } = v;
    if (step % 2 === 0) {
      const k = tone(v, 'sine', t, t + 0.16);
      k.osc.frequency.setValueAtTime(145, t);
      k.osc.frequency.exponentialRampToValueAtTime(38, t + 0.12);
      k.gain.gain.setValueAtTime(0.22, t);
      k.gain.gain.exponentialRampToValueAtTime(0.001, t + 0.15);
    }
    const filter = v.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(650, t);
    filter.connect(v.out);
    const bass = tone(v, 'sawtooth', t, t + 0.19, filter);
    bass.osc.frequency.setValueAtTime(BASS[step]!, t);
    bass.gain.gain.setValueAtTime(0.05, t);
    bass.gain.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
    if (step % 2 === 1) {
      const h = noiseThrough(v, 'highpass', t, t + 0.06, Math.random() * 0.5);
      h.filter.frequency.value = 6500;
      h.gain.gain.setValueAtTime(0.035, t);
      h.gain.gain.exponentialRampToValueAtTime(0.001, t + 0.05);
    }
  }
}
