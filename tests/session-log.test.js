import test from 'node:test';
import assert from 'node:assert/strict';

import { SessionLog } from '../src/presence/session-log.js';

test('one visit is one entry that keeps the highest level it reached', () => {
  const log = new SessionLog();
  assert.equal(log.update('none', '', 0), false);
  assert.equal(log.update('person', 'someone', 1000), true);
  assert.equal(log.update('person', 'someone', 2000), false);
  assert.equal(log.update('face', 'a face', 3000), true);
  assert.equal(log.update('person', 'someone', 4000), false);
  assert.equal(log.update('none', '', 5000), true);
  assert.deepEqual(log.entries, [{ label: 'a face', level: 'face', start: 1000, end: 5000 }]);
});

test('a failure ends the visit and stands on its own, newest first', () => {
  const log = new SessionLog();
  log.update('person', 'someone', 1000);
  log.addFailure('stopped', 2000);
  assert.deepEqual(log.entries.map((e) => [e.level, e.start, e.end]), [
    ['failed', 2000, 2000],
    ['person', 1000, 2000],
  ]);
});

test('old entries make room for new ones', () => {
  const log = new SessionLog(2);
  for (const t of [0, 10, 20]) {
    log.update('person', 'someone', t);
    log.update('none', '', t + 5);
  }
  assert.deepEqual(log.entries.map((e) => e.start), [20, 10]);
});

test('a visit while the user was away does not touch one that is still going on', () => {
  const log = new SessionLog();
  log.update('person', 'someone', 1000);
  log.addAwayVisit('while away', { start: 200, end: 900 });
  assert.equal(log.update('none', '', 5000), true);
  assert.deepEqual(log.entries.map((e) => [e.level, e.start, e.end]), [
    ['away', 200, 900],
    ['person', 1000, 5000],
  ]);
});
