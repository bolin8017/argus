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

test('keeps detecting while another tab is in front', async () => {
  const { page, errors } = await openApp(browser, server.url);
  await startDetecting(page);

  await whileHidden(page, async () => {
    await sleep(1000);
    const from = (await readUi(page)).results;
    await sleep(4000);
    const ui = await readUi(page);
    assert.equal(ui.hidden, true);
    const results = ui.results - from;
    assert.ok(results >= 4, `only ${results} results in 4 s while hidden`);
    assert.ok(results <= 14, `${results} results in 4 s: more than three a second`);
    assert.equal(ui.status, 'running');
  });
  assert.deepEqual(errors, []);
  await page.close();
});

test('says so when the camera is disconnected', async () => {
  const { page } = await openApp(browser, server.url);
  await startDetecting(page);

  await page.evaluate(() => {
    const [track] = document.getElementById('video').srcObject.getVideoTracks();
    track.stop();
    track.dispatchEvent(new Event('ended')); // stop() itself does not announce the end
  });

  const ui = await readUi(page);
  assert.equal(ui.status, 'detection stopped: the camera was disconnected');
  assert.equal(ui.lamp, 'failed');
  assert.equal(ui.canStart, true);
  assert.match(ui.title, /^偵測中斷/);

  await startDetecting(page);
  assert.equal((await readUi(page)).status, 'running');
  await page.close();
});

test('says so when frames silently stop arriving', async () => {
  const { page } = await openApp(browser, server.url);
  await startDetecting(page);

  await page.evaluate(() => document.getElementById('video').srcObject.getVideoTracks()[0].stop());
  await waitForUi(page, () => document.getElementById('status').dataset.tone === 'error', 20_000);

  const ui = await readUi(page);
  assert.equal(ui.status, 'detection stopped: no camera frames for 10 s');
  assert.equal(ui.lamp, 'failed');
  await page.close();
});

test('stop leaves nothing on screen and a restart reuses the loaded models', async () => {
  const { page, errors } = await openApp(browser, server.url);
  for (let round = 0; round < 4; round++) {
    await startDetecting(page);
    await click(page, '#stop');
    await sleep(700); // long enough for an unfinished frame to come back
    const paintedPixels = await page.evaluate(() => {
      const canvas = document.getElementById('overlay');
      const { data } = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
      return data.filter((value, i) => i % 4 === 3 && value > 0).length;
    });
    const ui = await readUi(page);
    assert.equal(paintedPixels, 0);
    assert.equal(ui.tracks, '0');
    assert.equal(ui.workers <= 2, true); // one, or two where WebGPU is missing
  }
  const { workers } = await readUi(page);
  await startDetecting(page);
  assert.equal((await readUi(page)).workers, workers);
  assert.deepEqual(errors, []);
  await page.close();
});
