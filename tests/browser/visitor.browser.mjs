import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';

import { launchChrome, openApp, readUi, startDetecting, startServer, waitForUi } from './harness.mjs';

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

test('a second person behind the user raises the alert', async () => {
  const { page, errors } = await openApp(browser, server.url);
  await startDetecting(page);
  await waitForUi(page, () => document.getElementById('presence-lamp').dataset.state === 'face');

  assert.equal((await readUi(page)).tracks, '2');
  assert.deepEqual(errors, []);
  await page.close();
});
