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
  assert.equal(ui.tone, 'face');
  assert.match(ui.title, /^有人面向螢幕/);
  assert.deepEqual(ui.log, ['有人面向螢幕']);

  // Without the color channel the page stays calm, but still says who is there.
  await click(page, '#alert-ch-visual');
  await waitForUi(page, () => document.documentElement.dataset.tone === 'watching', 5000);
  const calm = await readUi(page);
  assert.equal(calm.headline, '有人面向螢幕');
  assert.match(calm.title, /^看守中/);
  assert.deepEqual(errors, []);
  await page.close();
});

test('the tab itself shows a visitor while another tab is in front', async () => {
  const { page } = await openApp(browser, server.url);
  const calmIcon = await page.$eval('#favicon', (el) => el.href);
  await whileHidden(page, async () => {
    await click(page, '#start');
    await waitForUi(page, () => document.title.startsWith('有人面向螢幕'));
    assert.notEqual(await page.$eval('#favicon', (el) => el.href), calmIcon);
  });
  await page.close();
});

test('an alert can be tried without a visitor', async () => {
  const { page, errors } = await openApp(browser, server.url);
  await click(page, '[data-try="person"]');
  const trying = await readUi(page);
  assert.equal(trying.headline, '背後有人');
  assert.equal(trying.tone, 'person');
  assert.match(trying.detail, /試一次/);

  await waitForUi(page, () => document.documentElement.dataset.tone === 'idle', 5000);
  const after = await readUi(page);
  assert.equal(after.canStart, true);
  assert.deepEqual(after.log, []);
  assert.deepEqual(errors, []);
  await page.close();
});
