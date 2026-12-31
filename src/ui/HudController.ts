import { h } from './dom';
import { TopBar } from './TopBar';
import { Hero } from './Hero';
import { GrapePanel } from './GrapePanel';
import { DanmakuBar } from './DanmakuBar';
import { EntryGate } from './EntryGate';
import type { PartyEventBus } from '../core/PartyEventBus';
import type { Scheduler } from '../core/Scheduler';
import type { StateMachine } from '../core/StateMachine';
import type { Phase } from '../core/types';
import type { GrapeTimer } from '../features/GrapeTimer';

export interface HudActions {
  enter(): void;
  danmaku(text: string): void;
  rehearse(): void;
  mute(): void;
}

export interface HudDeps {
  bus: PartyEventBus;
  scheduler: Scheduler;
  sm: StateMachine;
  grapes: GrapeTimer;
  actions: HudActions;
}

export class HudController {
  private gate: EntryGate;
  private top = new TopBar();
  private hero: Hero;
  private grapePanel: GrapePanel;
  private bar: DanmakuBar;
  private vignette = h('div', { class: 'vignette', 'aria-hidden': 'true' });
  private flashEl = h('div', { class: 'flash', 'aria-hidden': 'true' });
  private fadeEl = h('div', { class: 'fade', 'aria-hidden': 'true' });
  private flashes: number[] = [];

  constructor(private d: HudDeps) {
    this.hero = new Hero(d.scheduler.scope('headline'));
    this.grapePanel = new GrapePanel(d.grapes, d.scheduler.scope('ribbon'));
    this.bar = new DanmakuBar((t) => d.actions.danmaku(t));
    this.gate = new EntryGate(() => d.actions.enter());
  }

  mount(root: HTMLElement): void {
    root.append(this.vignette, this.hero.el, this.top.el, this.grapePanel.el, this.bar.el, this.flashEl, this.fadeEl, this.gate.el);
    this.wire();
    addEventListener('keydown', (e) => this.key(e));
    this.top.setTitle(this.d.sm.state.title);
  }

  private wire(): void {
    const { bus, sm } = this.d;
    bus.on('phase:changed', ({ from, to, late }) => {
      this.setPhase(to);
      this.hero.setTarget(sm.state.targetTime);
      this.top.setTitle(to === 'celebrating' && late ? sm.state.headline : sm.state.title);
      if (to !== 'celebrating') this.hero.cancelHeadline();
      if (to === 'celebrating') {
        this.hero.clearFinal();
        if (!late && from !== null) {
          document.body.classList.add('show-opening');
          this.hero.celebrate(sm.state.headline, () => {
            this.top.setTitle(sm.state.headline);
            document.body.classList.remove('show-opening');
          });
        }
      }
      if (to !== 'celebrating' || late) document.body.classList.remove('show-opening');
    });
    bus.on('countdown:tick', (t) => this.hero.setTick(t));
    bus.on('countdown:second', ({ sec }) => {
      this.hero.strike(sec);
      this.vignette.animate([{ opacity: 0.25 }, { opacity: 0.6, offset: 0.2 }, { opacity: 0.25 }], { duration: 1000, fill: 'forwards' });
    });
    bus.on('tower:hp', ({ hp, status }) => { this.top.setHp(status === 'standing' ? hp : status === 'rebuilding' ? 100 : 0); });
    bus.on('grapes:tick', (s) => this.grapePanel.update(s));
    bus.on('config:apply', () => {
      this.top.setTitle(sm.state.phase === 'celebrating' && !document.body.classList.contains('show-opening') ? sm.state.headline : sm.state.title);
    });
  }

  private setPhase(p: Phase): void {
    document.body.dataset.phase = p;
    this.hero.showClock(p === 'countdown');
    if (p !== 'final10') this.vignette.getAnimations().forEach((a) => a.cancel());
  }

  setReducedMotion(on: boolean): void { this.hero.reducedMotion = on; }
  setFade(opacity: number): void { this.fadeEl.style.opacity = String(opacity); }

  /** White overlay, only at collapse: at most 3 per second, peak .35. */
  flash(amount: number): void {
    const now = performance.now();
    this.flashes = this.flashes.filter((t) => now - t < 1000);
    if (this.flashes.length >= 3) return;
    this.flashes.push(now);
    this.flashEl.animate([{ opacity: Math.min(0.35, amount) }, { opacity: 0 }], { duration: 320, easing: 'ease-out' });
  }

  /** The only shortcuts: R rehearses the last ten seconds, M mutes. */
  private key(e: KeyboardEvent): void {
    if (e.metaKey || e.ctrlKey || e.altKey || e.repeat || e.isComposing) return;
    if (e.target instanceof Element && e.target.closest('input, textarea')) return;
    const run = { r: this.d.actions.rehearse, m: this.d.actions.mute }[e.key.toLowerCase()];
    if (run) { e.preventDefault(); run(); }
  }
}
