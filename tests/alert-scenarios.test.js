import test, { mock } from 'node:test';
import assert from 'node:assert/strict';

globalThis.document ??= { querySelector: () => null, getElementById: () => null };

const { PresenceCoordinator } = await import('../src/presence/coordinator.js');
const { SoundChannel } = await import('../src/presence/channels/sound.js');
const { normalizeSettings } = await import('../src/presence/settings.js');
const { FacePipeline } = await import('../src/pipeline/face.js');
const { ByteTrackLite } = await import('../src/tracker/bytetrack-lite.js');

const PERSON = { x1: 100, y1: 0, x2: 300, y2: 600, score: 0.8, classId: 0 };

/** Play a scene through the real tracker, face throttle and coordinator; return what sounded. */
async function play({ settings = {}, fps, seconds, peopleAt, personAt, faceAt }) {
  const scene = peopleAt ?? ((i) => (personAt(i) ? [{ ...PERSON, face: faceAt }] : []));
  let now = 0;
  const clock = mock.method(performance, 'now', () => now);
  const alerts = [];
  const coordinator = new PresenceCoordinator();
  coordinator.settings = normalizeSettings({ alertMode: 'standard', ignoreSelf: false, ...settings });
  coordinator.sound = { play: (_volume, level) => alerts.push(level) };
  coordinator.visual = { setState() {} };
  coordinator._running = true;

  const tracker = new ByteTrackLite();
  const faces = new FacePipeline();
  let people = [];
  faces._cropToCanvas = async (_source, left) => people.find((p) => p.x1 === left);
  faces.human = {
    detect: async (person) => ({ face: person.face() ? [{ box: [10, 10, 50, 50], score: 0.9 }] : [] }),
  };

  for (let i = 0; i < fps * seconds; i++) {
    now = 1000 + (i * 1000) / fps;
    people = scene(i);
    const tracks = tracker.update(people);
    const found = await faces.detect({ width: 1280, height: 720 }, tracks, { nowMs: now });
    coordinator.tick(tracks, found.faces);
  }
  clock.mock.restore();
  return alerts;
}

for (const fps of [1, 2, 5, 30]) {
  test(`alerts on a visible face within the repeat interval at ${fps} fps`, async () => {
    const alerts = await play({ fps, seconds: 9, personAt: () => true, faceAt: () => true });
    assert.deepEqual(alerts, ['face']);
  });
}

test('still reports the person when face hits are too rare to qualify', async () => {
  const settings = { alertMode: 'custom', faceHits: 20 };
  const alerts = await play({ settings, fps: 5, seconds: 9, personAt: () => true, faceAt: () => true });
  assert.deepEqual(alerts, ['person']);
});

test('a flickering person repeats at the interval, not at every flicker', async () => {
  const flicker = (i) => i % 15 < 10;
  const alerts = await play({ fps: 30, seconds: 60, personAt: flicker, faceAt: () => false });
  assert.equal(alerts.length, 6);
});

test('a flickering person with a visible face does not bounce between levels', async () => {
  const flicker = (i) => i % 15 < 10;
  const alerts = await play({ fps: 30, seconds: 60, personAt: flicker, faceAt: () => true });
  assert.deepEqual(alerts, Array(6).fill('face'));
});

test('alerts again when someone returns after leaving', async () => {
  const visit = (i) => i < 30 || i >= 150;
  const alerts = await play({ fps: 30, seconds: 7, personAt: visit, faceAt: () => false });
  assert.deepEqual(alerts, ['person', 'person']);
});

test('volume 0 is silent instead of throwing', () => {
  const sound = new SoundChannel();
  let started = 0;
  const param = {
    setValueAtTime() {},
    exponentialRampToValueAtTime(value) {
      if (value === 0) throw new RangeError('target must not be 0'); // as the Web Audio API does
    },
  };
  sound.unlocked = true;
  sound.ctx = {
    currentTime: 0,
    createOscillator: () => ({ frequency: {}, connect() {}, start: () => { started += 1; }, stop() {} }),
    createGain: () => ({ gain: param, connect() {} }),
  };

  sound.play(0, 'face');
  assert.equal(started, 0);
  sound.play(0.5, 'face');
  assert.equal(started, 2);
});

test('a cleared number field falls back to the default instead of the minimum', () => {
  const cleared = normalizeSettings({ alertMode: 'custom', minScore: '', minPersonCount: '', repeatIntervalSec: '' });
  assert.equal(cleared.minScore, 0.35);
  assert.equal(cleared.minPersonCount, 1);
  assert.equal(cleared.repeatIntervalSec, 10);
});

test('minimum confidence cannot go below what the detector reports', () => {
  assert.equal(normalizeSettings({ alertMode: 'custom', minScore: 0.1 }).minScore, 0.25);
});

test('reports a detection failure once through the enabled channels', () => {
  const coordinator = new PresenceCoordinator();
  const played = [];
  const shown = [];
  coordinator.settings = normalizeSettings({ alertMode: 'standard' });
  coordinator.sound = { play: (_volume, level) => played.push(level) };
  coordinator.visual = { setState: (level) => shown.push(level) };

  coordinator.stop();
  coordinator.reportFailure();

  assert.deepEqual(played, ['failed']);
  assert.deepEqual(shown, ['none', 'failed']);
});

const yes = () => true;
const no = () => false;
/** Sitting at the laptop: the largest box, looking at the screen. */
const USER = { x1: 300, y1: 100, x2: 900, y2: 720, score: 0.9, classId: 0, face: yes };
const visitor = (face) => ({ x1: 950, y1: 150, x2: 1150, y2: 650, score: 0.8, classId: 0, face });

test('the user alone never sounds an alert', async () => {
  const settings = { ignoreSelf: true };
  const alerts = await play({ settings, fps: 15, seconds: 60, peopleAt: () => [USER] });
  assert.deepEqual(alerts, []);
});

test('a visitor facing away is a person alert, whatever the user\'s own face does', async () => {
  const settings = { ignoreSelf: true };
  const alerts = await play({ settings, fps: 15, seconds: 9, peopleAt: () => [USER, visitor(no)] });
  assert.deepEqual(alerts, ['person']);
});

test('a visitor facing the camera is a face alert', async () => {
  const settings = { ignoreSelf: true };
  const alerts = await play({ settings, fps: 15, seconds: 9, peopleAt: () => [USER, visitor(yes)] });
  assert.deepEqual(alerts, ['face']);
});

test('the minimum number of people does not count the user', async () => {
  const settings = { ignoreSelf: true, alertMode: 'custom', minPersonCount: 2 };
  const one = await play({ settings, fps: 15, seconds: 9, peopleAt: () => [USER, visitor(no)] });
  const second = { ...visitor(no), x1: 0, x2: 200 };
  const two = await play({ settings, fps: 15, seconds: 9, peopleAt: () => [USER, visitor(no), second] });
  assert.deepEqual([one, two], [[], ['person']]);
});

test('a tried alert ends on its own, even while the models are still loading', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const shown = [];
  const played = [];
  const coordinator = new PresenceCoordinator({ setState: (level) => shown.push(level) });
  coordinator.settings = normalizeSettings({ alertMode: 'standard' });
  coordinator.sound = { unlock: async () => {}, play: (_volume, level) => played.push(level) };

  await coordinator.onSessionStart();
  await coordinator.tryAlert('person');
  t.mock.timers.tick(10_000);

  assert.deepEqual(shown, ['none', 'person', 'none']);
  assert.deepEqual(played, ['person']);
});
