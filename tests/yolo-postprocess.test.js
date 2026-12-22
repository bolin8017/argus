import test from 'node:test';
import assert from 'node:assert/strict';

import { YoloDetector } from '../src/detector/yolo.js';

const ANCHORS = 8400;
// 1280x720 letterboxed into 640x640: half scale, 140 px bars above and below.
const LETTERBOX = { scale: 0.5, padX: 0, padY: 140 };

/** Build a raw [84, 8400] output from [anchor, cx, cy, w, h, classId, score] rows. */
function rawOutput(rows) {
  const data = new Float32Array(84 * ANCHORS);
  for (const [i, cx, cy, w, h, classId, score] of rows) {
    [cx, cy, w, h].forEach((v, c) => { data[c * ANCHORS + i] = v; });
    data[(4 + classId) * ANCHORS + i] = score;
  }
  return data;
}

const decode = (rows) => new YoloDetector('unused')._postprocess(rawOutput(rows), LETTERBOX, 1280, 720);

test('maps a letterboxed box back to source pixels', () => {
  const [det] = decode([[0, 320, 320, 100, 200, 0, 0.9]]);

  assert.deepEqual([det.x1, det.y1, det.x2, det.y2], [540, 160, 740, 560]);
  assert.ok(Math.abs(det.score - 0.9) < 1e-6);
});

test('keeps people only and drops low scores', () => {
  const dets = decode([
    [0, 100, 300, 50, 50, 0, 0.9],
    [1, 300, 300, 50, 50, 56, 0.95],
    [2, 500, 300, 50, 50, 0, 0.2],
  ]);

  assert.equal(dets.length, 1);
});

test('merges overlapping boxes and keeps the best score', () => {
  const dets = decode([
    [0, 320, 320, 100, 200, 0, 0.6],
    [1, 322, 321, 100, 200, 0, 0.8],
    [2, 100, 320, 100, 200, 0, 0.7],
  ]);

  assert.deepEqual(dets.map((d) => Math.round(d.score * 10)), [8, 7]);
});
