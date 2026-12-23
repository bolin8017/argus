import test from 'node:test';
import assert from 'node:assert/strict';

/** Just enough browser for the coordinator: no page, no saved settings. */
globalThis.document = { getElementById: () => null };
globalThis.localStorage = { getItem: () => null, setItem() {} };
globalThis.window = {};
const { PresenceCoordinator } = await import('../src/presence/coordinator.js');

const USER = { id: 1, x1: 0, y1: 0, x2: 500, y2: 700, score: 0.9, confirmed: true, missed: 0 };
const VISITOR = { id: 2, x1: 600, y1: 100, x2: 750, y2: 500, score: 0.9, confirmed: true, missed: 0 };

function start(t, { cover = true, allowed = true } = {}) {
  let now = 1000;
  t.mock.method(performance, 'now', () => now);
  const shown = [];
  const visual = { setState: (level, label, opts) => shown.push({ level, ...opts }) };
  const presence = new PresenceCoordinator(visual);
  const channels = { sound: true, notification: false, visual: true, cover };
  presence.settings = { ...presence.settings, channels, coverUrl: '' };
  const alerts = [];
  presence._fireChannels = (level) => alerts.push(level);
  let covers = 0;
  let open = false;
  let closed = false;
  const opened = [];
  presence.cover = {
    get isOpen() { return open; },
    get wasClosed() { return closed; },
    open: (url) => { covers += 1; opened.push(url); open = allowed; closed = false; return allowed; },
    close: () => { open = false; },
  };
  presence._running = true;
  /** Three frames a second, as in the app. */
  const run = (seconds, people) => {
    for (let i = 0; i < seconds * 3; i++) {
      now += 333;
      presence.tick(people);
    }
    return shown.at(-1);
  };
  return { presence, run, alerts, covers: () => covers, opened, closeNotes: () => { open = false; closed = true; } };
}

test('a visit covers the browser once and alerts once', (t) => {
  const s = start(t);
  s.run(3, [USER]);
  assert.equal(s.covers(), 0);
  assert.equal(s.run(30, [USER, VISITOR]).hush, 'covered');
  assert.equal(s.covers(), 1);
  assert.deepEqual(s.opened, [''], 'the notes, as the address is empty');
  assert.deepEqual(s.alerts, ['person'], 'repeats stay out, the first alert does not');

  s.closeNotes(); // the user goes back while the visitor is still there
  assert.equal(s.run(30, [USER, VISITOR]).hush, 'quiet');
  assert.equal(s.covers(), 1);
  assert.deepEqual(s.alerts, ['person']);

  s.run(5, [USER]);
  s.run(3, [USER, VISITOR]);
  assert.equal(s.covers(), 2, 'the next visit covers again');
  assert.deepEqual(s.alerts, ['person', 'person']);
});

test('acknowledging stops the repeats until the visitor leaves', (t) => {
  const s = start(t, { cover: false });
  s.run(3, [USER, VISITOR]);
  s.presence.acknowledge();
  assert.equal(s.run(60, [USER, VISITOR]).hush, 'quiet');
  assert.deepEqual(s.alerts, ['person']);
  assert.equal(s.run(5, [USER]).hush, '');
  s.run(3, [USER, VISITOR]);
  assert.deepEqual(s.alerts, ['person', 'person']);
});

test('alerts go on as usual when Chrome blocks the cover', (t) => {
  const s = start(t, { allowed: false });
  assert.equal(s.run(25, [USER, VISITOR]).hush, '');
  assert.equal(s.covers(), 1);
  assert.deepEqual(s.alerts, ['person', 'person', 'person']);
});
