import test from 'node:test';
import assert from 'node:assert/strict';

import {
  ALERT_MODE_CUSTOM,
  ALERT_MODE_STANDARD,
  ALERT_PRESETS,
  DEFAULTS,
  loadSettings,
  normalizeSettings,
} from '../src/presence/settings.js';

test('defaults use the standard preset', () => {
  assert.equal(DEFAULTS.alertMode, ALERT_MODE_STANDARD);
  assert.equal(DEFAULTS.enterMs, ALERT_PRESETS.standard.enterMs);
  assert.equal(DEFAULTS.faceWindowMs, ALERT_PRESETS.standard.faceWindowMs);
  assert.equal(DEFAULTS.faceHits, ALERT_PRESETS.standard.faceHits);
  assert.equal(DEFAULTS.repeatIntervalSec, ALERT_PRESETS.standard.repeatIntervalSec);
});

test('normalizes known preset mode values to that preset', () => {
  const quiet = normalizeSettings({ alertMode: 'quiet' });
  assert.equal(quiet.alertMode, 'quiet');
  assert.equal(quiet.enterMs, ALERT_PRESETS.quiet.enterMs);
  assert.equal(quiet.minScore, ALERT_PRESETS.quiet.minScore);
  assert.equal(quiet.faceWindowMs, ALERT_PRESETS.quiet.faceWindowMs);
  assert.equal(quiet.faceHits, ALERT_PRESETS.quiet.faceHits);
  assert.equal(quiet.leaveMs, ALERT_PRESETS.quiet.leaveMs);
  assert.equal(quiet.repeatIntervalSec, ALERT_PRESETS.quiet.repeatIntervalSec);
});

test('advanced values switch the mode to custom', () => {
  const custom = normalizeSettings({
    alertMode: 'standard',
    enterMs: 700,
    faceWindowMs: 2500,
    faceHits: 3,
  });

  assert.equal(custom.alertMode, ALERT_MODE_CUSTOM);
  assert.equal(custom.enterMs, 700);
  assert.equal(custom.faceWindowMs, 2500);
  assert.equal(custom.faceHits, 3);
});

test('confirmed-only filtering makes preset settings custom', () => {
  const custom = normalizeSettings({
    alertMode: 'standard',
    useConfirmedOnly: true,
  });

  assert.equal(custom.alertMode, ALERT_MODE_CUSTOM);
  assert.equal(custom.useConfirmedOnly, true);
});

test('clamps face thresholds to usable ranges', () => {
  const normalized = normalizeSettings({
    alertMode: 'custom',
    faceWindowMs: 10,
    faceHits: 99,
  });

  assert.equal(normalized.alertMode, ALERT_MODE_CUSTOM);
  assert.equal(normalized.faceWindowMs, 250);
  assert.equal(normalized.faceHits, 20);
});

test('settings saved before the time-based fields keep their mode and other values', () => {
  const standard = normalizeSettings({ ...DEFAULTS, enterMs: undefined, leaveMs: undefined, consecutiveFrames: 2, leaveFrames: 4 });
  assert.deepEqual(standard, DEFAULTS);

  const custom = normalizeSettings({ alertMode: 'custom', minPersonCount: 2, consecutiveFrames: 9, leaveFrames: null });
  assert.equal(custom.minPersonCount, 2);
  assert.equal(custom.leaveMs, DEFAULTS.leaveMs);
});

function loadSaved(saved) {
  globalThis.localStorage = { getItem: () => JSON.stringify(saved) };
  try {
    return loadSettings();
  } finally {
    delete globalThis.localStorage;
  }
}

test('leaving the user out is on by default, and keeps what older settings trigger on', () => {
  assert.equal(DEFAULTS.ignoreSelf, true);

  // "2 people" used to mean the user plus one visitor; now the user is not counted.
  const workaround = loadSaved({ alertMode: 'custom', minPersonCount: 2 });
  assert.deepEqual([workaround.ignoreSelf, workaround.minPersonCount], [true, 1]);

  const alreadyMigrated = loadSaved({ alertMode: 'custom', minPersonCount: 2, ignoreSelf: true });
  assert.equal(alreadyMigrated.minPersonCount, 2);
});

test('the cover page is a web address, completed when typed without https', () => {
  const saved = (coverUrl) => normalizeSettings({ coverUrl }).coverUrl;
  assert.equal(saved(undefined), 'https://www.google.com/', 'until the user chooses');
  assert.equal(saved(''), '', 'emptied on purpose: the notes');
  assert.equal(saved('https://example.com/board?id=1'), 'https://example.com/board?id=1');
  assert.equal(saved(' example.com/board '), 'https://example.com/board');
  assert.equal(saved('http://intranet:8080'), 'http://intranet:8080/');
  for (const bad of ['', undefined, 'not a page', 'javascript://%0aalert(1)', 'file:///c:/notes.txt']) {
    assert.equal(saved(bad), '', String(bad));
  }
});
