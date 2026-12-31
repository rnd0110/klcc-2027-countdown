import { h } from './dom';
import { S } from '../content/strings';
import type { LocalEvents } from '../core/PartyEventBus';
import type { Scope } from '../core/Scheduler';

const STRIKE = 'cubic-bezier(.2,1.4,.4,1)';

export class Hero {
  readonly el: HTMLElement;
  private digits: HTMLElement[] = [];
  private target = h('div', { class: 'hero-target num' });
  private finals = [h('div', { class: 'final num', 'aria-hidden': 'true' }), h('div', { class: 'final num', 'aria-hidden': 'true' })];
  private flip = 0;
  private headline = h('div', { class: 'headline', hidden: true });
  private clock: HTMLElement;
  reducedMotion = false;

  constructor(private scope: Scope) {
    const unit = (i: number) => {
      const d = h('span', { class: `digit num${i === 3 ? ' digit--sec' : ''}` }, '00');
      this.digits[i] = d;
      return h('div', { class: 'unit' }, d, h('span', { class: 'unit-label' }, S.units[i]!));
    };
    this.clock = h('div', { class: 'clock', role: 'timer' },
      h('div', { class: 'group group--l' }, unit(0), unit(1)),
      h('div', { class: 'group group--r' }, unit(2), unit(3)),
      this.target);
    this.el = h('section', { class: 'hero' }, this.clock, ...this.finals, this.headline);
  }

  setTarget(ts: number): void {
    const d = new Date(ts);
    const p = (n: number) => String(n).padStart(2, '0');
    this.target.textContent = `${d.getFullYear()}.${p(d.getMonth() + 1)}.${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
  }

  setTick(t: LocalEvents['countdown:tick']): void {
    [t.days, t.hours, t.mins, t.secs].forEach((v, i) => {
      const el = this.digits[i]!;
      const text = String(v).padStart(2, '0');
      if (el.textContent === text) return;
      el.textContent = text;
      if (!this.reducedMotion) el.animate([{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }], { duration: 260, easing: 'ease-out' });
    });
  }

  showClock(on: boolean): void { this.clock.hidden = !on; }

  strike(sec: number): void {
    const el = this.finals[(this.flip ^= 1)]!;
    el.replaceChildren(h('span', { class: 'final-glyph' }, String(sec)));
    el.classList.toggle('final--ten', sec === 10);
    el.classList.toggle('final--last', sec <= 3);
    const still = this.reducedMotion;
    el.animate(
      [
        { offset: 0, opacity: 0, transform: `translate(-50%,-50%) scale(${still ? 1 : 1.28})`, filter: still ? 'none' : 'blur(10px)', easing: STRIKE },
        // the beat: land a touch large, then settle across the second
        { offset: 0.24, opacity: 1, transform: `translate(-50%,-50%) scale(${still ? 1 : 1.06})`, filter: 'blur(0px)' },
        { offset: 0.8, opacity: 1, transform: 'translate(-50%,-50%) scale(1)', filter: 'blur(0px)' },
        { offset: 1, opacity: 0, transform: `translate(-50%,-50%) scale(${still ? 1 : 0.94})`, filter: 'blur(0px)' },
      ],
      { duration: 1000, fill: 'forwards' },
    );
  }

  /** 6s headline that then travels into the top bar. */
  celebrate(text: string, dock: () => void): void {
    this.cancelHeadline();
    const chars = Array.from(text).map((c, i) => {
      const s = h('span', { style: `animation-delay:${i * 30}ms` });
      s.textContent = c === ' ' ? '\u00a0' : c;
      return s;
    });
    this.headline.replaceChildren(h('h2', { 'aria-label': text }, ...chars), h('i', { class: 'rule' }));
    this.headline.hidden = false;
    this.scope.after(6, () => {
      const box = this.headline.getBoundingClientRect();
      const dy = 42 - (box.top + box.height / 2);
      const anim = this.headline.animate(
        [{ transform: this.headline.style.transform || 'translate(-50%,-50%)', opacity: 1 }, { transform: `translate(-50%,calc(-50% + ${dy}px)) scale(.2)`, opacity: 0 }],
        { duration: this.reducedMotion ? 200 : 900, easing: 'cubic-bezier(.65,0,.35,1)' });
      this.headline.style.opacity = '0';
      anim.onfinish = () => { this.headline.hidden = true; this.headline.style.opacity = ''; dock(); };
    });
  }

  cancelHeadline(): void {
    this.scope.cancel();
    this.headline.getAnimations().forEach((a) => a.cancel());
    this.headline.style.opacity = '';
    this.headline.hidden = true;
  }

  clearFinal(): void { for (const f of this.finals) f.getAnimations().forEach((a) => a.cancel()); }
}
