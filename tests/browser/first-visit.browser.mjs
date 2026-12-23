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

const FIRST = { firstVisit: true };

/** What the user can see now; page.click() also needs its target in sight. */
const seen = (page) =>
  page.evaluate(() => {
    const shown = (el) => el.checkVisibility();
    return {
      setup: document.documentElement.dataset.setup,
      question: [...document.querySelectorAll('.question')].filter(shown).map((el) => el.textContent),
      buttons: [...document.querySelectorAll('.actions button, .setup-nav button, #camera-on')]
        .filter(shown)
        .map((el) => el.textContent),
      picture: shown(document.getElementById('camera-picture')),
    };
  });

test('leads through the camera, the alerts and the tab switch, then watches', async () => {
  const { page, errors } = await openApp(browser, server.url, undefined, FIRST);
  assert.deepEqual((await seen(page)).buttons, ['開始設定', '不設定，直接開始']);

  await page.click('#setup-begin');
  assert.deepEqual(await seen(page), {
    setup: 'steps',
    question: ['攝影機拍得到你背後嗎？'],
    buttons: ['打開攝影機', '下一步', '跳過，其餘用預設值'],
    picture: false,
  });
  await page.click('#camera-on');
  await waitForUi(page, () => document.documentElement.dataset.phase === 'watching');
  assert.equal((await seen(page)).picture, true);
  assert.equal((await seen(page)).setup, 'steps', 'starting the camera does not end the setup');

  await page.click('#setup-next');
  assert.deepEqual((await seen(page)).question, ['背後有人時，要怎麼告訴你？']);
  await page.click('#setup-next');
  assert.deepEqual(await seen(page), {
    setup: 'steps',
    question: ['有人來時，要不要換掉畫面？'],
    buttons: ['完成', '上一步'],
    picture: false,
  });
  await page.click('#setup-next');
  assert.equal((await readUi(page)).phase, 'watching');
  assert.deepEqual(await seen(page), {
    setup: 'done',
    question: [],
    buttons: ['停止看守', '現在就放到角落'],
    picture: false,
  });
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('argus.uiSettings.v1')).setupDone), true);
  assert.deepEqual(errors, []);
  await page.close();
});

test('says what to do when the camera is refused during the setup', async () => {
  const { page } = await openApp(
    browser,
    server.url,
    () => {
      const real = MediaDevices.prototype.getUserMedia;
      MediaDevices.prototype.getUserMedia = async function (...args) {
        if (window.__allowed) return real.apply(this, args);
        throw new DOMException('refused', 'NotAllowedError');
      };
    },
    FIRST,
  );
  await page.click('#setup-begin');
  await page.click('#camera-on');
  await waitForUi(page, () => document.documentElement.dataset.phase === 'failed');
  assert.equal((await readUi(page)).headline, '沒有攝影機權限');
  assert.deepEqual((await seen(page)).buttons, ['重新開始', '下一步', '跳過，其餘用預設值']);

  await page.evaluate(() => { window.__allowed = true; });
  await page.click('#start');
  await waitForUi(page, () => document.documentElement.dataset.phase === 'watching');
  assert.equal((await seen(page)).setup, 'steps');
  await page.close();
});

test('can start without the setup', async () => {
  const { page } = await openApp(browser, server.url, undefined, FIRST);
  await page.click('#start');
  await waitForUi(page, () => document.documentElement.dataset.phase === 'watching');
  assert.equal((await seen(page)).setup, 'done');
  await page.click('#stop');
  assert.deepEqual((await seen(page)).buttons, ['開始看守']);
  await page.close();
});

test('the drawing shows when the corner window changes', async () => {
  const { page } = await openApp(browser, server.url, undefined, FIRST);
  await waitForUi(page, () => document.getElementById('desk-visitor').value === '62', 5000);
  const sample = () => page.$eval('#desk-corner', (el) => el.textContent);
  assert.equal(await sample(), '背後有人');
  await page.focus('#desk-visitor');
  await page.keyboard.press('End');
  assert.equal(await sample(), '只有你');
  await page.keyboard.press('Home');
  assert.equal(await sample(), '只有你');
  await page.close();
});
