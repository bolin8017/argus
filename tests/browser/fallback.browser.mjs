import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';

import { click, launchChrome, openApp, readUi, sleep, startDetecting, startServer, waitForUi, whileHidden } from './harness.mjs';

let server;
let browser;

before(async () => {
  [server, browser] = await Promise.all([startServer(), launchChrome()]);
});

after(async () => {
  await browser?.close();
  server?.stop();
});

/** Page setup that swaps the detection worker for one of tests/fixtures/. */
const useWorker = (name) => `{
  const Counted = window.Worker;
  window.Worker = class extends Counted {
    constructor(_url, options) {
      super('/tests/fixtures/${name}', options);
    }
  };
}`;

test('says so when inference keeps failing, and can start again', async () => {
  const { page } = await openApp(browser, server.url, useWorker('failing-inference-worker.js'));
  await startDetecting(page);
  await waitForUi(page, () => document.documentElement.dataset.phase === 'failed', 25_000);

  const ui = await readUi(page);
  assert.match(ui.detail, /偵測模型一直出錯/);
  assert.match(ui.error, /simulated inference failure/);

  await startDetecting(page);
  assert.equal((await readUi(page)).phase, 'watching');
  await page.close();
});

test('falls back to WASM when WebGPU cannot start', async () => {
  const { page } = await openApp(browser, server.url, useWorker('broken-webgpu-worker.js'));
  await startDetecting(page);

  const ui = await readUi(page);
  assert.equal(ui.phase, 'watching');
  assert.equal(ui.backend, 'wasm');
  await page.close();
});

test('pauses honestly in browsers that stop video frames in hidden tabs', async () => {
  const { page } = await openApp(browser, server.url, () => {
    delete window.MediaStreamTrackProcessor; // as in Firefox
  });
  await startDetecting(page);
  assert.match((await readUi(page)).detail, /切到別的分頁會暫停偵測/);

  await whileHidden(page, async () => {
    await sleep(11_000); // longer than the stall limit: a pause is not a failure
    assert.match((await readUi(page)).title, /^已暫停/);
  });

  const from = (await readUi(page)).results;
  await sleep(2000);
  const ui = await readUi(page);
  assert.ok(ui.results > from, 'detection resumes when the tab is visible again');
  assert.equal(ui.phase, 'watching');
  assert.equal(ui.title.startsWith('已暫停'), false);

  // A quick restart must not leave the old frame timer running next to the new one.
  await click(page, '#stop');
  await startDetecting(page);
  const restarted = (await readUi(page)).results;
  await sleep(3000);
  const results = (await readUi(page)).results - restarted;
  assert.ok(results <= 11, `${results} results in 3 s: more than three a second`);
  await page.close();
});
