import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

import { ALERT_LABELS, OTHERS_LABELS } from '../src/presence/alert-level.js';
import { PROBLEM_HEADLINES, cameraProblem, formatDuration, problemFor } from '../src/ui/messages.js';
import { IDLE_HEADLINE, STARTING_HEADLINE } from '../src/ui/status-view.js';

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

test('the display font holds every character of the headlines', async () => {
  const glyphs = await readFile(new URL('../src/ui/fonts/glyphs.txt', import.meta.url), 'utf8');
  const headlines = [
    ...PROBLEM_HEADLINES,
    ...Object.values(ALERT_LABELS),
    ...Object.values(OTHERS_LABELS),
    IDLE_HEADLINE.replace('\u200b', ''),
    STARTING_HEADLINE,
    'Argus',
  ];
  const missing = [...new Set(headlines.join(''))].filter((ch) => !glyphs.includes(ch));
  assert.deepEqual(missing, []);
});
