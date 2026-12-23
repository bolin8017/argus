/**
 * The first visit: three steps, one decision each. The steps are the same
 * settings that later sit folded under the status, shown one at a time.
 *
 * `data-setup` on the root says where the user is, and app.css shows the parts
 * of the page that belong there: `new`, `steps` or `done`.
 */

import { loadUiSettings, saveUiSettings } from './display-settings.js';

const STEPS = 3;

export class Setup {
  /** @param {{ onDone: () => void }} opts after the last step, or when the user skips the rest */
  constructor({ onDone }) {
    this.onDone = onDone;
    this.root = document.documentElement;
    this.items = /** @type {NodeListOf<HTMLDetailsElement>} */ (document.querySelectorAll('.item'));
    this.next = /** @type {HTMLButtonElement} */ (document.getElementById('setup-next'));
    this.back = document.getElementById('setup-back');
    this.skip = document.getElementById('setup-skip');
    /** 0 outside the steps. */ this.step = 0;
    this.root.dataset.setup = this.isDone ? 'done' : 'new';

    this.next.addEventListener('click', () => (this.step === STEPS ? this.finish() : this.go(this.step + 1)));
    this.back.addEventListener('click', () => this.go(this.step - 1));
    this.skip.addEventListener('click', () => this.finish());
    for (const id of ['setup-begin', 'setup-again']) {
      document.getElementById(id).addEventListener('click', () => this.go(1));
    }
  }

  get isDone() {
    return loadUiSettings().setupDone;
  }

  /** @param {number} step from 1 */
  go(step) {
    this.step = step;
    this.root.dataset.setup = 'steps';
    for (const item of this.items) {
      item.open = item.dataset.step === String(step);
    }
    for (const el of /** @type {NodeListOf<HTMLElement>} */ (document.querySelectorAll('.progress li'))) {
      if (el.dataset.step === String(step)) el.setAttribute('aria-current', 'step');
      else el.removeAttribute('aria-current');
    }
    this.back.hidden = step === 1;
    this.skip.hidden = step === STEPS;
    this.next.textContent = step === STEPS ? '完成' : '下一步';
    /** @type {HTMLElement} */ (document.querySelector('.item[open] .question')).focus();
    scrollTo(0, 0);
  }

  /** Also for people who start without the steps. */
  finish() {
    const wasInSteps = this.step > 0;
    this.step = 0;
    saveUiSettings({ setupDone: true });
    this.root.dataset.setup = 'done';
    if (!wasInSteps) return;
    for (const item of this.items) item.open = false;
    scrollTo(0, 0);
    this.onDone();
  }
}
