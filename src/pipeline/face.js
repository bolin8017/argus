/**
 * Finds the face inside each person's box with YuNet, on the same ONNX Runtime
 * as the person detector. It stays on the CPU, where so small a model takes a
 * few milliseconds.
 *
 * Every box is scaled so that its longer side fills the input, which makes
 * distant faces large enough to find. All boxes, in and out, are pixels of the
 * unmirrored source.
 */

/**
 * @typedef Face
 * @property {number} x1
 * @property {number} y1
 * @property {number} x2
 * @property {number} y2
 * @property {number} score
 * @property {number} trackId
 * @property {boolean} fresh true when produced by a detector run in this frame
 */

import { loadOrtSession } from '../detector/ort-loader.js';
import { readSourceSize } from '../detector/yolo.js';

const MODEL_URL = '/models/yunet/face_detection_yunet_2026may.onnx';

/** Time between face detector runs on the same track. */
const FACE_PERIOD_MS = 500;

const INPUT_SIDE = 320;
const STRIDES = [8, 16, 32];

/**
 * High on purpose. A missed face is looked for again half a second later, but
 * hands, caps and patterned clothes taken for a face announce someone who has
 * their back turned.
 */
const MIN_SCORE = 0.75;

export class FacePipeline {
  constructor() {
    this.ort = null;
    this.session = null;
  }

  async init() {
    const { ort, session } = await loadOrtSession(MODEL_URL, { backend: 'wasm' });
    this.ort = ort;
    this.session = session;
    const canvas =
      typeof OffscreenCanvas === 'undefined' ? document.createElement('canvas') : new OffscreenCanvas(1, 1);
    canvas.width = INPUT_SIDE;
    canvas.height = INPUT_SIDE;
    this._ctx = canvas.getContext('2d', { willReadFrequently: true });
    return this;
  }

  /**
   * @param {CanvasImageSource} source
   * @param {import('../tracker/bytetrack-lite.js').Track[]} tracks
   * @param {{ nowMs?: number }} [ctx]
   * @returns {Promise<{ faces: Face[], faceMs: number }>} at most one face per track
   */
  async detect(source, tracks, ctx = {}) {
    const nowMs = ctx.nowMs ?? performance.now();
    const { srcW, srcH } = readSourceSize(source);
    /** @type {Face[]} */
    const faces = [];
    if (!srcW || !srcH) return { faces, faceMs: 0 };

    const t0 = performance.now();
    for (const track of tracks) {
      const due = nowMs - (track.lastFaceMs ?? -Infinity) >= FACE_PERIOD_MS;
      if (due) {
        const x = Math.max(0, Math.floor(track.x1));
        const y = Math.max(0, Math.floor(track.y1));
        const w = Math.max(1, Math.min(Math.floor(track.x2) - x, srcW - x));
        const h = Math.max(1, Math.min(Math.floor(track.y2) - y, srcH - y));
        track.lastFaceMs = nowMs;
        track.lastFace = await this._look(source, x, y, w, h);
      }
      if (track.lastFace) faces.push({ ...track.lastFace, trackId: track.id, fresh: due });
    }
    return { faces, faceMs: performance.now() - t0 };
  }

  /** The clearest face in one part of the source, or null. */
  async _look(source, x, y, w, h) {
    const scale = INPUT_SIDE / Math.max(w, h);
    const [drawW, drawH] = [w, h].map((side) => Math.max(1, Math.round(side * scale)));
    // The model takes any size in steps of its largest stride, so a tall box costs less than a square.
    const [inW, inH] = [drawW, drawH].map((side) => Math.ceil(side / 32) * 32);
    this._ctx.fillRect(0, 0, inW, inH);
    this._ctx.drawImage(source, x, y, w, h, 0, 0, drawW, drawH);

    const { data } = this._ctx.getImageData(0, 0, inW, inH);
    const plane = inW * inH;
    const input = new Float32Array(3 * plane);
    for (let i = 0; i < plane; i++) {
      // Blue, green, red from 0 to 255, as OpenCV feeds it.
      input[i] = data[4 * i + 2];
      input[plane + i] = data[4 * i + 1];
      input[2 * plane + i] = data[4 * i];
    }
    const outputs = await this.session.run({ input: new this.ort.Tensor('float32', input, [1, 3, inH, inW]) });
    const best = clearestFace(outputs, inW);
    if (best.score < MIN_SCORE) return null;
    return {
      x1: x + best.x1 / scale,
      y1: y + best.y1 / scale,
      x2: x + best.x2 / scale,
      y2: y + best.y2 / scale,
      score: best.score,
    };
  }
}

/**
 * Decode YuNet's output: for every stride a grid of cells, each with a class
 * score, an objectness score and a box relative to the cell.
 *
 * @param {Record<string, { data: Float32Array }>} outputs
 * @param {number} inputWidth
 */
export function clearestFace(outputs, inputWidth) {
  let best = { score: 0, x1: 0, y1: 0, x2: 0, y2: 0 };
  for (const stride of STRIDES) {
    const cls = outputs[`cls_${stride}`].data;
    const obj = outputs[`obj_${stride}`].data;
    const box = outputs[`bbox_${stride}`].data;
    const columns = inputWidth / stride;
    for (let i = 0; i < cls.length; i++) {
      const score = Math.sqrt(clamp01(cls[i]) * clamp01(obj[i]));
      if (score <= best.score) continue;
      const cx = ((i % columns) + box[4 * i]) * stride;
      const cy = (Math.floor(i / columns) + box[4 * i + 1]) * stride;
      const halfW = (Math.exp(box[4 * i + 2]) * stride) / 2;
      const halfH = (Math.exp(box[4 * i + 3]) * stride) / 2;
      best = { score, x1: cx - halfW, y1: cy - halfH, x2: cx + halfW, y2: cy + halfH };
    }
  }
  return best;
}

const clamp01 = (value) => Math.min(1, Math.max(0, value));
