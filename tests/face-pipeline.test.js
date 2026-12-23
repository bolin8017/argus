import test from 'node:test';
import assert from 'node:assert/strict';

import { clearestFace, FacePipeline } from '../src/pipeline/face.js';

const FRAME = { width: 100, height: 100 };
const track = () => ({ id: 42, x1: 10, y1: 20, x2: 50, y2: 80 });

test('marks a face fresh when it was looked for in this frame, stale until the next look', async () => {
  const pipeline = new FacePipeline();
  let looks = 0;
  pipeline._look = async () => {
    looks += 1;
    return { x1: 11, y1: 22, x2: 14, y2: 26, score: 0.9 };
  };
  const person = track();

  const detected = await pipeline.detect(FRAME, [person], { nowMs: 1000 });
  const cached = await pipeline.detect(FRAME, [person], { nowMs: 1100 });

  assert.deepEqual(detected.faces, [{ x1: 11, y1: 22, x2: 14, y2: 26, score: 0.9, trackId: 42, fresh: true }]);
  assert.equal(cached.faces[0].fresh, false);
  assert.equal(looks, 1);
});

test('forgets a face that the next look does not find', async () => {
  const pipeline = new FacePipeline();
  const answers = [{ x1: 11, y1: 22, x2: 14, y2: 26, score: 0.9 }, null];
  pipeline._look = async () => answers.shift();
  const person = track();

  await pipeline.detect(FRAME, [person], { nowMs: 1000 });
  assert.deepEqual((await pipeline.detect(FRAME, [person], { nowMs: 1600 })).faces, []);
});

/** YuNet's output for an input of 64x32 pixels with nothing in it. */
function emptyOutputs() {
  const outputs = {};
  for (const stride of [8, 16, 32]) {
    const cells = (64 / stride) * (32 / stride);
    outputs[`cls_${stride}`] = { data: new Float32Array(cells) };
    outputs[`obj_${stride}`] = { data: new Float32Array(cells) };
    outputs[`bbox_${stride}`] = { data: new Float32Array(4 * cells) };
  }
  return outputs;
}

test('decodes the clearest face of all strides', () => {
  const outputs = emptyOutputs();
  const put = (stride, cell, score, box) => {
    outputs[`cls_${stride}`].data[cell] = score;
    outputs[`obj_${stride}`].data[cell] = score;
    outputs[`bbox_${stride}`].data.set(box, 4 * cell);
  };
  put(8, 3, 0.5, [0, 0, 0, 0]);
  // Column 1, row 1 of the 4x2 grid: centre (1.5, 1.25) * 16, twice as wide and as high as the stride.
  put(16, 5, 0.75, [0.5, 0.25, Math.log(2), Math.log(2)]);

  const face = clearestFace(outputs, 64);
  assert.equal(face.score, 0.75);
  assert.deepEqual([face.x1, face.y1, face.x2, face.y2].map(Math.round), [8, 4, 40, 36]);
});

test('finds nothing in empty output', () => {
  assert.equal(clearestFace(emptyOutputs(), 64).score, 0);
});
