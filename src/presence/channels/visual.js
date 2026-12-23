/**
 * In-page visual presence indicator — lamp + optional stage emphasis.
 */

export class VisualChannel {
  /**
   * @param {{ stage?: HTMLElement | null, lamp?: HTMLElement | null, text?: HTMLElement | null }} els
   */
  constructor(els = {}) {
    this.stage = els.stage ?? null;
    this.lamp = els.lamp ?? null;
    this.text = els.text ?? null;
    this._shown = '';
  }

  setState(level, label) {
    const shown = `${level} ${label}`;
    if (this._shown === shown) return;
    this._shown = shown;
    const active = level === 'person' || level === 'face';
    if (this.stage) {
      this.stage.classList.toggle('presence-present', active);
      this.stage.classList.toggle('presence-face', level === 'face');
    }
    if (this.lamp) {
      this.lamp.dataset.state = level;
      this.lamp.setAttribute('aria-label', label);
    }
    if (this.text) this.text.textContent = label;
  }
}
