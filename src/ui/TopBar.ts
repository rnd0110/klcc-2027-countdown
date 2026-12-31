import { h } from './dom';
import { S } from '../content/strings';

/** Frameless monogram and title. Nothing here can be clicked. */
export class TopBar {
  readonly el: HTMLElement;
  private title = h('h1', { class: 'top-title' });
  private hp = h('div', { class: 'hp', hidden: true, role: 'meter', 'aria-label': 'HP', 'aria-valuemin': 0, 'aria-valuemax': 100 }, h('i'));

  constructor() {
    this.el = h('header', { class: 'top' },
      h('div', { class: 'brand' }, h('span', { class: 'mono' }, S.monogram), this.hp),
      this.title);
  }

  setTitle(t: string): void { this.title.textContent = t; }
  setHp(hp: number): void {
    this.hp.hidden = hp >= 100;
    this.hp.setAttribute('aria-valuenow', String(hp));
    (this.hp.firstElementChild as HTMLElement).style.transform = `scaleX(${hp / 100})`;
  }
}
