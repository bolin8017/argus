import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';

import { click, launchChrome, openApp, readCorner, readUi, startServer, waitForUi, whileHidden } from './harness.mjs';

let server;
let browser;

before(async () => {
  [server, browser] = await Promise.all([startServer(), launchChrome()]);
});

after(async () => {
  await browser?.close();
  server?.stop();
});

/** Replaces the detector, so that hours of coming and going can be played in no time. */
const fakeDetector = () => {
  let skipped = 0;
  const realNow = Date.now;
  Date.now = () => realNow() + skipped;
  let session;
  let worker;
  window.Worker = class {
    constructor() {
      worker = this;
    }
    postMessage(msg) {
      if (msg.type === 'init') setTimeout(() => this.onmessage({ data: { type: 'ready' } }));
      if (msg.type === 'start') session = msg.session;
    }
    terminate() {}
  };
  /** Somebody at the desk, or nobody, for this many seconds. */
  window.__desk = (seconds, someone) => {
    const track = { id: 1, x1: 300, y1: 100, x2: 900, y2: 700, score: 0.9, missed: 0, confirmed: true };
    for (let i = 0; i < seconds; i++) {
      skipped += 1000;
      const result = { type: 'result', session, tracks: someone ? [track] : [], faces: [], detectMs: 1, faceMs: 0 };
      worker.onmessage({ data: result });
    }
  };
};

test('says that someone was at the desk while the user was away', async () => {
  const { page, errors } = await openApp(browser, server.url, fakeDetector);
  await click(page, '#start');
  await waitForUi(page, () => document.documentElement.dataset.phase === 'watching');
  await page.click('#corner-open');
  await waitForUi(page, () => window.documentPictureInPicture.window, 5000);

  await whileHidden(page, async () => {
    await page.evaluate(() => {
      window.__desk(60, true); // the user works,
      window.__desk(600, false); // leaves for ten minutes,
      window.__desk(120, true); // someone else is there for two,
      window.__desk(300, false);
    });
    assert.deepEqual(await readCorner(page), { tone: 'watching', text: '你不在時有人來過', button: '好' });
    assert.equal(await page.$eval('#log-fold', (el) => el.open), false);
  });

  // Back on the page, the log is open and the corner window has nothing left to say.
  await waitForUi(page, () => document.getElementById('log-fold').open, 5000);
  assert.deepEqual((await readUi(page)).log, ['你不在時有人來過']);
  assert.equal(await page.$eval('.log-stay', (el) => el.textContent), '1 分鐘');
  assert.equal((await readCorner(page)).text, '只有你');

  await page.evaluate(() => window.__desk(3600, true)); // the user is back at work
  await page.evaluate(() => window.__desk(120, false));
  assert.equal((await readUi(page)).log.length, 1);
  assert.deepEqual(errors, []);
  await page.close();
});
