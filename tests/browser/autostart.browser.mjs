import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';

import { launchChrome, openApp, readUi, startServer, waitForUi } from './harness.mjs';

let server;
let browser;

before(async () => {
  [server, browser] = await Promise.all([
    startServer(),
    launchChrome('webcam-user-and-visitor.mjpeg'),
  ]);
});

after(async () => {
  await browser?.close();
  server?.stop();
});

const UI_SETTINGS = 'argus.uiSettings.v1';

test('starts by itself once the user asked for it, with sound and the corner window', async () => {
  const { page, errors } = await openApp(browser, server.url, () => {
    localStorage.setItem('argus.uiSettings.v1', JSON.stringify({ autoStart: true }));
    window.__tones = 0;
    const { start } = OscillatorNode.prototype;
    OscillatorNode.prototype.start = function (...args) {
      if (this.context.state === 'running') window.__tones += 1;
      return start.apply(this, args);
    };
    navigator.mediaSession.setActionHandler = (action, handler) => {
      if (action !== 'enterpictureinpicture') return;
      window.__onLeave = handler;
      window.__followedIn ??= document.documentElement.dataset.phase;
    };
  });
  await waitForUi(page, () => document.documentElement.dataset.level === 'face');
  await waitForUi(page, () => window.__tones > 0, 5000);
  assert.equal(await page.evaluate(() => typeof window.__onLeave), 'function');
  // The user may leave before the models are ready.
  assert.equal(await page.evaluate(() => window.__followedIn), 'starting');
  assert.equal((await readUi(page)).phase, 'watching');
  assert.deepEqual(errors, []);
  await page.close();
});

test('waits for a click until then, and remembers the choice', async () => {
  const { page } = await openApp(browser, server.url);
  assert.equal((await readUi(page)).phase, 'idle');
  await page.click('#auto-start');
  assert.equal((await readUi(page)).phase, 'idle');
  const saved = await page.evaluate((key) => JSON.parse(localStorage.getItem(key)), UI_SETTINGS);
  assert.equal(saved.autoStart, true);
  await page.close();
});
