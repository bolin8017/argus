/**
 * Page side of the detection worker: loads it, feeds it the camera, and reports
 * results or the reason why there are none.
 *
 * Frames reach the worker in one of two ways:
 *   - MediaStreamTrackProcessor on the page (Chromium): a stream that keeps
 *     flowing while the page is hidden.
 *   - Otherwise one ImageBitmap per video frame. Those callbacks stop when the
 *     page is hidden, so `keepsRunningHidden` is false and the UI must say so.
 */

import { FRAME_PERIOD_MS } from './frame-period.js';

const WORKER_URL = '/src/worker/vision-worker.js';

export class DetectionEngine {
  /**
   * @param {object} handlers
   * @param {(result: { tracks: any[], faces: any[], detectMs: number, faceMs: number }) => void} handlers.onResult
   * @param {(cause: 'no-frames' | 'inference' | 'crash', message: string) => void} handlers.onFailure detection has ended and needs a new start
   */
  constructor({ onResult, onFailure }) {
    this.onResult = onResult;
    this.onFailure = onFailure;
    /** @type {'webgpu' | 'wasm' | null} */ this.backend = null;
    this.keepsRunningHidden = 'MediaStreamTrackProcessor' in globalThis;
    /** @type {Worker | null} */ this._worker = null;
    this._session = 0;
    this._running = false;
    /** @type {HTMLVideoElement | null} */ this._video = null;
    this._frameSentMs = -Infinity;
    this._onVisibility = () => {
      this._worker?.postMessage({ type: 'pause', paused: document.hidden });
    };
  }

  /** Load the models once; later sessions reuse them. */
  async load() {
    if (this._worker) return;
    const reasons = [];
    // One worker per attempt: a failed WebGPU start leaves ONNX Runtime unusable for the rest of that worker's life.
    for (const backend of /** @type {const} */ (['webgpu', 'wasm'])) {
      const worker = new Worker(WORKER_URL, { type: 'module' });
      try {
        await initWorker(worker, backend);
        worker.onmessage = ({ data }) => this._onMessage(data);
        worker.onerror = (e) => this._fail('crash', e.message || 'the detection worker crashed');
        this._worker = worker;
        this.backend = backend;
        return;
      } catch (err) {
        worker.terminate();
        reasons.push(`${backend}: ${err.message}`);
      }
    }
    throw new Error(reasons.join('; '));
  }

  /**
   * @param {HTMLVideoElement} video already playing `track`
   * @param {MediaStreamTrack} track
   */
  start(video, track) {
    this._session += 1;
    this._running = true;
    const msg = { type: 'start', session: this._session };
    if (this.keepsRunningHidden) {
      const { readable } = new MediaStreamTrackProcessor({ track, maxBufferSize: 1 });
      this._worker.postMessage({ ...msg, stream: readable }, [readable]);
      return;
    }
    this._worker.postMessage(msg);
    this._video = video;
    document.addEventListener('visibilitychange', this._onVisibility);
    this._onVisibility(); // the tab may have been hidden while the models loaded
    this._requestFrame();
  }

  stop() {
    this._running = false;
    this._video = null;
    document.removeEventListener('visibilitychange', this._onVisibility);
    this._worker?.postMessage({ type: 'stop' });
  }

  _onMessage(msg) {
    if (!this._running || msg.session !== this._session) return;
    if (msg.type === 'stalled') {
      this._fail(msg.cause, msg.message);
      return;
    }
    if (msg.type === 'result') this.onResult(msg);
    if (this._video) {
      const wait = this._frameSentMs + FRAME_PERIOD_MS - performance.now();
      setTimeout(() => msg.session === this._session && this._requestFrame(), wait);
    }
  }

  /** Drop the worker as well: whatever broke may have left it unusable. */
  _fail(cause, message) {
    this._worker?.terminate();
    this._worker = null;
    this.stop();
    this.onFailure(cause, message);
  }

  _requestFrame() {
    const video = this._video;
    if (!video) return; // stopped while waiting
    const session = this._session;
    const send = async () => {
      if (!this._running || session !== this._session) return;
      this._frameSentMs = performance.now();
      const frame = await createImageBitmap(video);
      this._worker?.postMessage({ type: 'frame', session, frame }, [frame]);
    };
    if ('requestVideoFrameCallback' in video) video.requestVideoFrameCallback(send);
    else requestAnimationFrame(send);
  }
}

function initWorker(worker, backend) {
  return new Promise((resolve, reject) => {
    worker.onmessage = ({ data }) => {
      if (data.type === 'ready') resolve();
      else if (data.type === 'init-failed') reject(new Error(data.message));
    };
    worker.onerror = (e) => reject(new Error(e.message || 'the detection worker did not load'));
    worker.postMessage({ type: 'init', backend });
  });
}
