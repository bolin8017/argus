import test from 'node:test';
import assert from 'node:assert/strict';

import { AwayWatch } from '../src/presence/away.js';

const USER = 300_000;
const PASSER_BY = 40_000;

/** Plays [seconds, area] steps at three frames a second and collects the visits. */
function play(steps) {
  const watch = new AwayWatch();
  let now = 0;
  const visits = [];
  for (const [seconds, area] of steps) {
    for (let i = 0; i < seconds * 3; i++) {
      now += 1000 / 3;
      const visit = watch.tick(area, now);
      if (visit) visits.push([Math.round(visit.start / 1000), Math.round(visit.end / 1000)]);
    }
  }
  return visits;
}

test('someone at the empty desk is a visit, with when and how long', () => {
  assert.deepEqual(play([[60, USER], [120, 0], [30, 250_000], [60, 0]]), [[180, 210]]);
});

test('the user coming back to work is not a visit', () => {
  assert.deepEqual(play([[60, USER], [600, 0], [3600, USER], [30, 0]]), []);
});

test('a visitor counts even when the user returns afterwards', () => {
  assert.deepEqual(play([[60, USER], [120, 0], [20, USER], [300, 0], [1800, USER], [90, 0]]), [[180, 200]]);
});

test('leaning out of view, walking past and people in the background do not count', () => {
  assert.deepEqual(play([[60, USER], [40, 0], [20, USER], [40, 0], [20, USER]]), []);
  assert.deepEqual(play([[60, USER], [120, 0], [2, USER], [60, 0]]), []);
  assert.deepEqual(play([[60, USER], [120, 0], [60, PASSER_BY], [60, 0]]), []);
});

test('a missed frame does not split a visit', () => {
  assert.deepEqual(play([[60, USER], [120, 0], [10, USER], [1, 0], [10, USER], [60, 0]]), [[180, 201]]);
});
