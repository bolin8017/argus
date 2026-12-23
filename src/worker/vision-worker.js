/**
 * Detection worker: owns both models and turns camera frames into results.
 *
 * It runs in a worker because browsers stop a hidden page's video callbacks and
 * animation frames, but not its workers. Argus is mostly used from a hidden tab.
 *
 * Page -> worker
 *   { type: 'init', backend }             load the models on 'webgpu' or 'wasm'
 *   { type: 'start', session, stream? }   stream: ReadableStream<VideoFrame>
 *   { type: 'frame', session, frame }     one ImageBitmap, when there is no stream
 *   { type: 'pause', paused }             the page cannot send frames for now
 *   { type: 'stop' }
 * Worker -> page
 *   { type: 'ready' } | { type: 'init-failed', message }
 *   { type: 'result', session, tracks, faces, detectMs, faceMs }
 *   { type: 'frame-error', session }      the next frame may be sent
 *   { type: 'stalled', session, cause, message } no result for STALL_SECONDS
 */

import { PersonPipeline } from '../pipeline/person.js';
import { FacePipeline } from '../pipeline/face.js';
import { FRAME_PERIOD_MS } from './frame-period.js';

const STALL_SECONDS = 10;

/** @type {PersonPipeline} */ let person;
/** @type {FacePipeline} */ let face;

let session = 0; // 0 while stopped
let paused = false;
let quietSeconds = 0;
let lastError = '';
let cancelStream = () => {};
/** Frames are handled one at a time, also across a quick stop and start. */
let queue = Promise.resolve();

async function init(backend) {
  if (backend === 'webgpu' && !(await navigator.gpu?.requestAdapter())) {
    throw new Error('no WebGPU adapter');
  }
  person = await new PersonPipeline({ detector: { backend } }).init();
  face = await new FacePipeline().init();
  // The first inference compiles shaders; do it now so the first real frame is not mistaken for a stall.
  await person.detector.infer(new OffscreenCanvas(640, 360));
}

async function handleFrame(frame, forSession) {
  try {
    if (forSession !== session) return;
    const { tracks, detectMs } = await person.detect(frame);
    const { faces, faceMs } = await face.detect(frame, tracks);
    if (forSession !== session) return;
    quietSeconds = 0;
    lastError = '';
    postMessage({ type: 'result', session, tracks, faces, detectMs, faceMs });
  } catch (err) {
    lastError = err?.message ?? String(err);
    console.error('[vision-worker] frame failed:', err);
    postMessage({ type: 'frame-error', session: forSession });
  } finally {
    frame.close();
  }
}

async function readStream(stream, forSession) {
  const reader = stream.getReader();
  cancelStream = () => reader.cancel().catch(() => {}); // makes the pending or next read() return `done`
  if (forSession !== session) cancelStream();
  let due = 0;
  for (;;) {
    const { value: frame, done } = await reader.read();
    if (done) return;
    const now = performance.now();
    if (now < due) {
      frame.close();
      continue;
    }
    // Counting from the due time keeps the average rate: camera frames rarely land on it exactly.
    due = Math.max(due, now - FRAME_PERIOD_MS) + FRAME_PERIOD_MS;
    await handleFrame(frame, forSession);
  }
}

function start(msg) {
  session = msg.session;
  paused = false;
  quietSeconds = 0;
  lastError = '';
  queue = queue
    .then(() => {
      person.reset();
      return msg.stream ? readStream(msg.stream, msg.session) : undefined;
    })
    .catch((err) => {
      lastError = err?.message ?? String(err); // the stall check reports it
      console.error('[vision-worker] stream failed:', err);
    });
}

function stop() {
  session = 0;
  cancelStream();
}

// Counting ticks instead of comparing clocks keeps a laptop waking from sleep from looking like a stall.
setInterval(() => {
  if (!session || paused) return;
  quietSeconds += 1;
  if (quietSeconds < STALL_SECONDS) return;
  postMessage({
    type: 'stalled',
    cause: lastError ? 'inference' : 'no-frames',
    session,
    message: lastError || `no camera frames for ${STALL_SECONDS} s`,
  });
  stop();
}, 1000);

onmessage = async ({ data: msg }) => {
  switch (msg.type) {
    case 'init':
      try {
        await init(msg.backend);
        postMessage({ type: 'ready' });
      } catch (err) {
        console.error(`[vision-worker] ${msg.backend} failed:`, err);
        postMessage({ type: 'init-failed', message: err?.message ?? String(err) });
      }
      break;
    case 'start':
      start(msg);
      break;
    case 'frame':
      queue = queue.then(() => handleFrame(msg.frame, msg.session));
      break;
    case 'pause':
      paused = msg.paused;
      quietSeconds = 0;
      break;
    case 'stop':
      stop();
      break;
  }
};
