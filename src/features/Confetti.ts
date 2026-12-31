import confetti from 'canvas-confetti';
import { h } from '../ui/dom';

const COLORS = ['#F7E7B4', '#E8C97B', '#C49A4A', '#D3D9E4', '#F4F6FA'];

export class Confetti {
  private fire: confetti.CreateTypes;

  constructor(root: HTMLElement) {
    const canvas = h('canvas', { class: 'confetti', 'aria-hidden': 'true' });
    root.append(canvas);
    this.fire = confetti.create(canvas, { resize: true, useWorker: false });
  }

  burst(intense: boolean): void {
    const base = { colors: COLORS, disableForReducedMotion: true, ticks: intense ? 260 : 180 };
    const n = intense ? 140 : 60;
    void this.fire({ ...base, particleCount: n, spread: 70, angle: 60, origin: { x: 0, y: 0.75 }, startVelocity: 55 });
    void this.fire({ ...base, particleCount: n, spread: 70, angle: 120, origin: { x: 1, y: 0.75 }, startVelocity: 55 });
  }

  clear(): void { this.fire.reset(); }
}
