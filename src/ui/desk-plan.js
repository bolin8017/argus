/**
 * The desk seen from above: the user, what the camera sees, and the aisle. The
 * person in the aisle can be moved, to see when the corner window changes.
 */

/** Where the camera's view crosses the aisle, in the drawing's own units. */
const VIEW = { from: 111, to: 449 };
const WIDTH = 560;
/** Half a person, which is as close to the edge as the slider's thumb gets. */
const MARGIN = 40;
const WALK_MS = 1800;

export class DeskPlan {
  constructor() {
    this.figure = document.getElementById('desk-plan');
    this.slider = /** @type {HTMLInputElement} */ (document.getElementById('desk-visitor'));
    this.corner = document.getElementById('desk-corner');
    this.slider.addEventListener('input', () => {
      this._walking = false;
      this._place();
    });
    this._place();
  }

  /** Someone walks up once, so that the drawing explains itself. */
  walkIn() {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const to = Number(this.slider.value);
    const from = Number(this.slider.max);
    const start = performance.now();
    this._walking = true;
    const step = (now) => {
      if (!this._walking) return;
      const t = Math.min(1, (now - start) / WALK_MS);
      this.slider.value = String(from + (to - from) * (1 - (1 - t) ** 2));
      this._place();
      if (t < 1) requestAnimationFrame(step);
    };
    this.slider.value = String(from);
    this._place();
    requestAnimationFrame(step);
  }

  _place() {
    const x = MARGIN + (Number(this.slider.value) / Number(this.slider.max)) * (WIDTH - 2 * MARGIN);
    const seen = x > VIEW.from && x < VIEW.to;
    this.figure.style.setProperty('--visitor-x', `${x}px`);
    this.figure.dataset.seen = String(seen);
    this.slider.setAttribute('aria-valuetext', seen ? '在攝影機看得到的範圍，小視窗變色' : '攝影機看不到，小視窗不變');
    this.corner.dataset.tone = seen ? 'person' : 'watching';
    this.corner.querySelector('.corner-text').textContent = seen ? '背後有人' : '只有你';
  }
}
