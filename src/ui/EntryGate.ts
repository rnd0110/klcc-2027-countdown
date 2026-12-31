import { h } from './dom';
import { S } from '../content/strings';

/**
 * Browsers need a gesture for audio. The gate never blocks the countdown, and stays up past
 * midnight until it is used, so one button is all there ever is.
 */
export class EntryGate {
  readonly el: HTMLElement;

  constructor(enter: () => void) {
    this.el = h('div', { class: 'gate' },
      h('button', { type: 'button', class: 'gate-enter', onclick: () => {
        document.body.classList.add('entered');
        this.el.classList.add('gate--out');
        this.el.inert = true;
        enter();
      } }, S.enter));
  }
}
