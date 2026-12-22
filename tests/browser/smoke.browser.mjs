import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';

import {
  click,
  launchChrome,
  openApp,
  readUi,
  sleep,
  startDetecting,
  startServer,
  waitForUi,
  whileHidden,
} from './harness.mjs';

let server;
let browser;

before(async () => {
  [server, browser] = await Promise.all([startServer(), launchChrome()]);
});

after(async () => {
  await browser?.close();
  server?.stop();
});

test('the user alone raises no alert until they choose to be counted', async () => {
  const { page, errors } = await openApp(browser, server.url);

  await startDetecting(page);
  await sleep(3000); // every preset would have alerted by now
  const alone = await readUi(page);
  assert.equal(alone.tracks, '1');
  assert.equal(alone.headline, '沒有其他人');

  await click(page, '#alert-ignore-self');
  await waitForUi(page, () => document.documentElement.dataset.level !== 'none');
  const running = await readUi(page);
  assert.equal(running.phase, 'watching');
  assert.match(running.backend, /^(webgpu|wasm)$/);

  await page.click('#stop');
  const stopped = await readUi(page);
  assert.equal(stopped.phase, 'idle');
  assert.equal(stopped.level, 'none');
  assert.deepEqual(errors, []);
});

test('starting in a hidden tab without background frames counts as a pause', async () => {
  const { page } = await openApp(browser, server.url, () => {
    delete window.MediaStreamTrackProcessor; // as in Firefox
  });
  await whileHidden(page, async () => {
    await click(page, '#start');
    await waitForUi(page, () => document.documentElement.dataset.phase === 'watching');
    await sleep(11_000); // longer than the stall limit
    const ui = await readUi(page);
    assert.equal(ui.phase, 'watching');
    assert.match(ui.title, /^已暫停/);
  });
  await waitForUi(page, () => window.__results > 0, 20_000);
  await page.close();
});
