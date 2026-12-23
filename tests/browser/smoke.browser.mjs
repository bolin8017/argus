import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';

import { launchChrome, openApp, readUi, startServer, waitForUi } from './harness.mjs';

let server;
let browser;

before(async () => {
  [server, browser] = await Promise.all([startServer(), launchChrome()]);
});

after(async () => {
  await browser?.close();
  server?.stop();
});

test('detects the person on the webcam and clears the alert on stop', async () => {
  const { page, errors } = await openApp(browser, server.url);

  await page.click('#start');
  await waitForUi(page, () => document.getElementById('presence-lamp').dataset.state !== 'none');
  const running = await readUi(page);
  assert.equal(running.status, 'running');
  assert.match(running.backend, /^(webgpu|wasm)$/);

  await page.click('#stop');
  const stopped = await readUi(page);
  assert.equal(stopped.status, 'stopped');
  assert.equal(stopped.lamp, 'none');
  assert.deepEqual(errors, []);
});
