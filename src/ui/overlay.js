/**
 * Overlay renderer: draws people (and, on the manual test page, faces) on top of the video.
 *
 * Mirror handling:
 *   The page may CSS-mirror the visible video for self-view feel
 *   (transform: scaleX(-1)), but the detector always runs on the raw,
 *   un-mirrored frame. So the box coordinates we receive are in raw-video
 *   space, and _box() flips them to match what the user sees.
 */

const TRACK_COLORS = [
  '#22d3ee', '#a78bfa', '#f472b6', '#facc15',
  '#34d399', '#fb923c', '#60a5fa', '#f87171',
];

// The state colors of status-view.js: gray for the user, amber for others, brighter once a face shows.
const SELF = { color: '#c9ced2', text: '#24292c' };
const PERSON = { color: '#8a5a00', text: '#ffffff' };
const FACE = { color: '#ffb02e', text: '#241a07' };

export class Overlay {
  /**
   * @param {HTMLCanvasElement} canvas
   * @param {{ mirrored?: boolean }} [opts]
   */
  constructor(canvas, opts = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.mirrored = opts.mirrored ?? false;
  }

  /**
   * Match the canvas backing store to the video's intrinsic resolution.
   * Call this when the video metadata changes (e.g. webcam started).
   */
  resizeTo(width, height) {
    if (this.canvas.width !== width) this.canvas.width = width;
    if (this.canvas.height !== height) this.canvas.height = height;
  }

  clear() {
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
  }

  /**
   * What the user sees: who is them, who is not, and whose face is visible.
   * @param {import('../tracker/bytetrack-lite.js').Track[]} tracks
   * @param {{ selfId: number | null, faceIds: Set<number> }} who
   */
  drawPeople(tracks, { selfId, faceIds }) {
    this.clear();
    for (const t of tracks) {
      if (t.id === selfId) this._box(t, SELF, '你', { quiet: true });
      else if (faceIds.has(t.id)) this._box(t, FACE, '看得到臉');
      else this._box(t, PERSON, selfId === null ? '人' : '其他人');
    }
  }

  /**
   * What the detectors report, with ids and scores, for tests/face.html.
   * @param {import('../tracker/bytetrack-lite.js').Track[]} tracks
   * @param {import('../pipeline/face.js').Face[]} [faces]
   */
  drawTracks(tracks, faces = []) {
    this.clear();
    const text = '#0f1115';
    for (const t of tracks) {
      const color = TRACK_COLORS[t.id % TRACK_COLORS.length];
      this._box(t, { color, text }, `#${t.id}  ${(t.score * 100).toFixed(0)}%`);
    }
    for (const f of faces) {
      this._box(f, { color: '#34d399', text }, `face ${(f.score * 100).toFixed(0)}%`, { quiet: true });
    }
  }

  /**
   * @param {{ x1: number, y1: number, x2: number, y2: number }} box in raw-video space
   * @param {{ color: string, text: string }} style
   * @param {string} label
   * @param {{ quiet?: boolean }} [opts] quiet boxes are thin and dashed
   */
  _box({ x1, y1, x2, y2 }, { color, text }, label, { quiet = false } = {}) {
    const { ctx } = this;
    const W = this.canvas.width;
    const unit = W / (this.canvas.clientWidth || W); // one CSS pixel, so labels stay readable at any size
    const w = x2 - x1;
    const h = y2 - y1;
    const x = this.mirrored ? W - x2 : x1;

    ctx.strokeStyle = color;
    ctx.lineWidth = unit * (quiet ? 1.5 : 3);
    ctx.setLineDash(quiet ? [unit * 5, unit * 5] : []);
    ctx.beginPath();
    ctx.roundRect(x, y1, w, h, unit * 8);
    ctx.stroke();

    const size = Math.round(unit * 14);
    const pad = size * 0.45;
    ctx.font = `700 ${size}px system-ui, "PingFang TC", "Microsoft JhengHei UI", sans-serif`;
    ctx.textBaseline = 'middle';
    const tagW = ctx.measureText(label).width + pad * 2;
    const tagH = size + pad * 1.3;
    // Above the box, or inside when the person fills the frame.
    const above = y1 - tagH - unit * 4;
    const tagX = Math.max(0, x) + (above < 0 ? unit * 5 : 0);
    const tagY = above < 0 ? Math.max(0, y1) + unit * 5 : above;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.roundRect(tagX, tagY, tagW, tagH, tagH / 2);
    ctx.fill();
    ctx.fillStyle = text;
    ctx.fillText(label, tagX + pad, tagY + tagH / 2);
  }
}

/**
 * Tiny exponential moving average for HUD numbers (FPS / detectMs).
 * Public so the app layer doesn't need its own implementation.
 */
export class EMA {
  constructor(alpha = 0.1) {
    this.alpha = alpha;
    this.value = null;
  }
  push(x) {
    this.value = this.value == null ? x : this.alpha * x + (1 - this.alpha) * this.value;
    return this.value;
  }
  reset() { this.value = null; }
}
