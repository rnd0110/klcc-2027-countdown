import { h } from '../ui/dom';

export const COMBO_WINDOW = 2200;

/** Counts quick successive shots; only escalates shells while celebrating. */
export class Combo {
  readonly el = h('div', { class: 'combo num', 'aria-hidden': 'true' });
  count = 0;
  private last = 0;
  private anim: Animation | null = null;

  constructor(private now: () => number = () => performance.now()) {}

  hit(x: number, y: number): number {
    const t = this.now();
    this.count = t - this.last < COMBO_WINDOW ? this.count + 1 : 1;
    this.last = t;
    if (this.count >= 3) {
      this.el.textContent = `×${this.count}`;
      this.el.style.left = `${Math.min(x + 22, innerWidth - 60)}px`;
      this.el.style.top = `${Math.max(y - 36, 8)}px`;
      this.anim?.cancel();
      this.anim = this.el.animate([{ opacity: 1 }, { opacity: 0.85, offset: 0.4 }, { opacity: 0 }], { duration: COMBO_WINDOW, fill: 'forwards' });
    }
    return this.count;
  }
}
