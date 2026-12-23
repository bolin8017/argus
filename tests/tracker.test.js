import test from 'node:test';
import assert from 'node:assert/strict';

import { ByteTrackLite } from '../src/tracker/bytetrack-lite.js';

const box = (x, score = 0.8) => ({ x1: x, y1: 0, x2: x + 100, y2: 200, score, classId: 0 });

test('keeps one id while a box moves and confirms it after three hits', () => {
  const tracker = new ByteTrackLite();
  const seen = [0, 10, 20].map((x) => tracker.update([box(x)])[0]);

  assert.deepEqual(new Set(seen.map((t) => t.id)), new Set([1]));
  assert.equal(seen[2].confirmed, true);
});

test('smooths matched boxes toward the new detection', () => {
  const tracker = new ByteTrackLite({ emaAlpha: 0.5 });
  tracker.update([box(0)]);
  const [track] = tracker.update([box(20)]);

  assert.equal(track.x1, 10);
});

test('gives a second person a separate id', () => {
  const tracker = new ByteTrackLite();
  tracker.update([box(0)]);
  const tracks = tracker.update([box(0), box(500)]);

  assert.deepEqual(tracks.map((t) => t.id), [1, 2]);
});

test('hides a missed track, restores its id, and drops it after maxMissed', () => {
  const tracker = new ByteTrackLite({ maxMissed: 2 });
  tracker.update([box(0)]);

  assert.deepEqual(tracker.update([]), []);
  assert.equal(tracker.update([box(0)])[0].id, 1);

  for (let i = 0; i < 3; i++) tracker.update([]);
  assert.equal(tracker.update([box(0)])[0].id, 2);
});
