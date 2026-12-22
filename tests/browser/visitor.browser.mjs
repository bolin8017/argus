import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';

import {
  click,
  launchChrome,
  openApp,
  readUi,
  startDetecting,
  startServer,
  waitForUi,
  whileHidden,
} from './harness.mjs';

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
  await waitForUi(page, () => document.documentElement.dataset.level === 'face');

  const ui = await readUi(page);
  assert.equal(ui.tracks, '2');
  assert.equal(ui.ground, 'face');
  assert.match(ui.title, /^偵測到別人的臉/);
  assert.deepEqual(ui.log, ['偵測到別人的臉']);

  // The visitor is on the left of the mirrored preview, and the eye looks there.
  const gaze = await page.evaluate(() => document.documentElement.style.getPropertyValue('--gaze-x'));
  assert.ok(Number(gaze) < -0.3, `eye looks at ${gaze}`);

  // Without the color channel the page stays calm, but still says who is there.
  await click(page, '#alert-ch-visual');
  await waitForUi(page, () => document.documentElement.dataset.ground === 'watching', 5000);
  const calm = await readUi(page);
  assert.equal(calm.headline, '偵測到別人的臉');
  assert.match(calm.title, /^看守中/);
  assert.deepEqual(errors, []);
  await page.close();
});

test('the tab itself shows a visitor while another tab is in front', async () => {
  const { page } = await openApp(browser, server.url);
  const calmIcon = await page.$eval('#favicon', (el) => el.href);
  await whileHidden(page, async () => {
    await click(page, '#start');
    await waitForUi(page, () => document.title.startsWith('偵測到別人的臉'));
    assert.notEqual(await page.$eval('#favicon', (el) => el.href), calmIcon);
  });
  await page.close();
});

test('an alert can be tried without a visitor', async () => {
  const { page, errors } = await openApp(browser, server.url);
  await click(page, '[data-try="person"]');
  const trying = await readUi(page);
  assert.equal(trying.headline, '有其他人');
  assert.equal(trying.ground, 'person');
  assert.match(trying.detail, /試一次/);

  await waitForUi(page, () => document.documentElement.dataset.ground === 'idle', 5000);
  const after = await readUi(page);
  assert.equal(after.canStart, true);
  assert.deepEqual(after.log, []);
  assert.deepEqual(errors, []);
  await page.close();
});
