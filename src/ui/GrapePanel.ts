import { h } from './dom';
import { S } from '../content/strings';
import { INTERVAL, PREP_GAP, type GrapeTimer } from '../features/GrapeTimer';
import type { LocalEvents } from '../core/PartyEventBus';
import type { Scope } from '../core/Scheduler';

const G = S.grapes;
const NS = 'http://www.w3.org/2000/svg';
/** How long the finished ribbon stays, and how long it takes to leave. */
export const DONE_SECONDS = 5;
const FADE_SECONDS = 0.9;

/** The ceremonial ribbon in the upper sky: twelve orbs, one per bell. It takes no input. */
export class GrapePanel {
  readonly el: HTMLElement;
  private num = h('b', { class: 'num' });
  private pill = h('span', { class: 'ribbon-pill' }, G.underPill);
  private orbs = Array.from({ length: 12 }, (_, i) => h('li', { class: 'orb' }, h('span', { class: 'num' }, String(i + 1))));
  private fill = h('i', { class: 'ribbon-fill' });
  private wish = h('p', { class: 'ribbon-wish', 'aria-live': 'polite' });
  private safety = h('p', { class: 'ribbon-safety' }, G.safety);
  private ring: SVGSVGElement;
  private arc: SVGCircleElement;
  private ringKey = '';

  constructor(private timer: GrapeTimer, private scope: Scope) {
    this.ring = document.createElementNS(NS, 'svg');
    this.ring.setAttribute('viewBox', '0 0 100 100');
    this.ring.setAttribute('class', 'orb-ring');
    this.ring.setAttribute('aria-hidden', 'true');
    this.arc = document.createElementNS(NS, 'circle');
    for (const [k, v] of Object.entries({ cx: '50', cy: '50', r: '46', pathLength: '100' })) this.arc.setAttribute(k, v);
    this.ring.append(this.arc);
    this.el = h('aside', { class: 'ribbon', hidden: true, 'aria-label': G.title },
      h('div', { class: 'ribbon-head' }, h('h2', {}, G.title), h('span', { class: 'ribbon-count' }, G.ordinal, this.num, G.ofTotal), this.pill),
      h('div', { class: 'ribbon-track' }, this.fill, h('ol', { class: 'ribbon-orbs' }, ...this.orbs)),
      this.wish, this.safety);
  }

  update({ index, prep, done }: LocalEvents['grapes:tick']): void {
    this.scope.cancel();
    const idle = !index && !prep && !done;
    this.show(!idle);
    if (idle) return;
    this.el.classList.toggle('is-done', done);
    this.pill.hidden = !this.timer.underTable || done;
    this.num.textContent = ` ${done ? 12 : index} `;
    const current = done ? 12 : index;
    this.orbs.forEach((orb, i) => {
      orb.className = `orb${done || i < current - 1 ? ' is-eaten' : i === current - 1 ? ' is-now' : ''}`;
    });
    this.fill.style.transform = `scaleX(${Math.max(0, current - 1) / 11})`;
    const text = done ? G.done : prep ? (this.timer.underTable ? G.prepUnder : G.prep) : G.wishes[index - 1]!;
    if (this.wish.textContent !== text) {
      this.wish.textContent = text;
      this.wish.animate([{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], { duration: 480, easing: 'cubic-bezier(.16,1,.3,1)' });
    }
    this.sweep(index, prep, done);
    if (done) {
      this.scope.after(DONE_SECONDS, () => {
        this.el.classList.add('is-out');
        this.scope.after(FADE_SECONDS, () => this.show(false));
      });
    }
  }

  private show(on: boolean): void {
    this.el.hidden = !on;
    this.el.classList.remove('is-out');
    document.body.classList.toggle('grape-on', on);
  }

  /** The ring around the current orb empties over the three seconds of its bell. */
  private sweep(index: number, prep: number, done: boolean): void {
    const key = `${index}:${prep}:${done}`;
    if (key === this.ringKey) return;
    this.ringKey = key;
    this.arc.getAnimations().forEach((a) => a.cancel());
    const orb = this.orbs[index - 1];
    if (done || !orb) return this.ring.remove();
    orb.append(this.ring);
    this.arc.animate([{ strokeDashoffset: 0 }, { strokeDashoffset: 100 }], { duration: prep ? PREP_GAP : INTERVAL[this.timer.mode], fill: 'forwards' });
  }
}
