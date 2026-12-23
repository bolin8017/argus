import test from 'node:test';
import assert from 'node:assert/strict';

import { cameraProblem, formatDuration, problemFor } from '../src/ui/messages.js';

test('every camera error leads to a problem with advice', () => {
  const causes = ['NotAllowedError', 'NotFoundError', 'NotReadableError', 'OverconstrainedError'].map(
    (name) => cameraProblem({ name }),
  );
  assert.deepEqual(causes, ['camera-denied', 'camera-missing', 'camera-busy', 'camera-error']);
  for (const cause of causes) assert.match(problemFor(cause).help, /重新開始/);
});

test('durations read naturally', () => {
  const minute = 60_000;
  assert.deepEqual(
    [0, 59_999, minute, 59 * minute, 60 * minute, 125 * minute].map(formatDuration),
    ['0 秒', '59 秒', '1 分鐘', '59 分鐘', '1 小時', '2 小時 5 分鐘'],
  );
});
