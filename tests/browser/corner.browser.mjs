import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';

import {
  click,
  launchChrome,
  openApp,
  readCorner,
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
  [server, browser] = await Promise.all([
    startServer(),
    launchChrome('webcam-user-and-visitor.mjpeg'),
  ]);
});

after(async () => {
  await browser?.close();
  server?.stop();
});

/** Remembers what the page tells Chrome to do when the user leaves. Chrome itself acts on https:// only. */
const spyOnLeaving = () => {
  navigator.mediaSession.setActionHandler = (action, handler) => {
    if (action === 'enterpictureinpicture') window.__onLeave = handler;
  };
};

test('the corner window follows the state until the user stops', async () => {
  const { page, errors } = await openApp(browser, server.url, spyOnLeaving);
  assert.equal(await page.$eval('#corner-open', (el) => el.hidden), true);
  await startDetecting(page);
  assert.equal(await page.evaluate(() => typeof window.__onLeave), 'function');

  await page.click('#corner-open'); // a real click: Chrome asks for a user gesture
  await waitForUi(page, () => window.documentPictureInPicture.window?.document.body.dataset.tone === 'face');
  assert.deepEqual(await readCorner(page), { tone: 'face', text: '有人面向螢幕', button: '知道了' });

  // It keeps up while another tab is in front, and drops the color when the user turns that off.
  await whileHidden(page, async () => {
    await click(page, '#alert-ch-visual');
    await waitForUi(page, () => window.documentPictureInPicture.window.document.body.dataset.tone === 'watching', 5000);
    assert.equal((await readCorner(page)).text, '有人面向螢幕');
  });

  await click(page, '#stop');
  assert.equal(await page.evaluate(() => window.__onLeave), null);
  await waitForUi(page, () => !window.documentPictureInPicture.window, 5000);
  assert.deepEqual(errors, []);
  await page.close();
});

test('acknowledging a visitor keeps the rest of the visit calm', async () => {
  const { page, errors } = await openApp(browser, server.url);
  await startDetecting(page);
  await page.click('#corner-open');
  await waitForUi(page, () => window.documentPictureInPicture.window?.document.body.dataset.tone === 'face');
  await page.evaluate(() => window.documentPictureInPicture.window.document.querySelector('button').click());

  assert.deepEqual(await readCorner(page), { tone: 'watching', text: '這次先不提醒', button: '' });
  await sleep(1500);
  const ui = await readUi(page);
  assert.equal(ui.tone, 'watching');
  assert.equal(ui.headline, '有人面向螢幕');
  assert.match(ui.detail, /人離開後恢復/);
  assert.deepEqual(errors, []);
  await page.close();
});

test('the corner window stays to say that detection ended on its own', async () => {
  const { page } = await openApp(browser, server.url);
  await startDetecting(page);
  await page.click('#corner-open');
  await waitForUi(page, () => window.documentPictureInPicture.window, 5000);

  await page.evaluate(() => {
    const [track] = document.getElementById('video').srcObject.getVideoTracks();
    track.stop();
    track.dispatchEvent(new Event('ended')); // stop() itself does not announce the end
  });
  assert.deepEqual(await readCorner(page), { tone: 'failed', text: '偵測中斷', button: '' });
  await page.close();
});

test('works without the corner window in browsers that lack it', async () => {
  const { page, errors } = await openApp(browser, server.url, () => {
    delete window.documentPictureInPicture; // as in Safari
  });
  await startDetecting(page);
  assert.equal(await page.$eval('#corner-open', (el) => el.hidden), true);
  assert.match((await readUi(page)).detail, /可以切到別的分頁|出現/);
  await click(page, '#stop');
  assert.deepEqual(errors, []);
  await page.close();
});
