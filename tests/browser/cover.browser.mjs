import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';

import { click, launchChrome, openApp, readCorner, sleep, startDetecting, startServer, waitForUi } from './harness.mjs';

const WEBCAM = 'webcam-user-and-visitor.mjpeg';
let server;

before(async () => {
  server = await startServer();
});

after(() => server?.stop());

const setCoverUrl = (page, address) =>
  page.$eval('#alert-cover-url', (el, value) => {
    el.value = value;
    el.dispatchEvent(new Event('change'));
  }, address);

const notesOf = async (browser) => (await browser.pages()).filter((p) => p.url().endsWith('/notes/'));

test('notes cover the browser once per visit', async () => {
  const browser = await launchChrome(WEBCAM);
  try {
    const { page, errors } = await openApp(browser, server.url);
    assert.equal(await page.$eval('#alert-cover-url', (el) => el.value), 'https://www.google.com/');
    await setCoverUrl(page, ''); // the notes
    await click(page, '#alert-ch-cover');
    assert.equal(await page.$eval('#alert-cover-hint', (el) => el.textContent), '');
    for (const preview of await notesOf(browser)) await preview.close();

    await startDetecting(page);
    await click(page, '#corner-open');
    await waitForUi(page, () => {
      const body = window.documentPictureInPicture.window?.document.body;
      return body?.dataset.tone === 'face' && body.textContent.includes('Argus');
    });
    assert.equal(await page.evaluate(() => document.hidden), true, 'the notes are in front, in the same window');
    const [notes, ...more] = await notesOf(browser);
    assert.equal(more.length, 0);
    assert.deepEqual(await readCorner(page), { tone: 'face', text: 'Argus', button: '' });

    await notes.type('#notes', '會議記錄');
    await notes.close(); // back to the user's own screen, with the visitor still there
    await waitForUi(page, () => window.documentPictureInPicture.window.document.body.textContent.includes('這次先不提醒'), 5000);
    await sleep(1500);
    assert.equal((await notesOf(browser)).length, 0);
    assert.equal(await page.evaluate(() => localStorage.getItem('argus.notes.v1')), '會議記錄');
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});

test('a page of another site can cover the browser instead', async () => {
  const site = createServer((req, res) => res.end('work')).listen(0);
  const browser = await launchChrome(WEBCAM);
  try {
    const { page, errors } = await openApp(browser, server.url);
    const work = `http://127.0.0.1:${site.address().port}/`;
    const workPages = async () => (await browser.pages()).filter((p) => p.url() === work);
    await setCoverUrl(page, work);
    const rejects = await page.$eval('#alert-cover-url', (el) => {
      const { value } = el;
      const type = (text) => {
        el.value = text;
        el.dispatchEvent(new Event('change'));
        return el.validationMessage;
      };
      return [type('not a page') !== '', type(value) === ''];
    });
    assert.deepEqual(rejects, [true, true]);
    await click(page, '#alert-ch-cover');
    await sleep(500);
    const previews = await workPages();
    assert.equal(previews.length, 1);
    await previews[0].close();

    await startDetecting(page);
    await click(page, '#corner-open');
    await waitForUi(page, () => window.documentPictureInPicture.window?.document.body.textContent.includes('Argus'));
    await sleep(1500); // the tie to the other site is cut by now, which must not look like a closed window
    assert.deepEqual(await readCorner(page), { tone: 'face', text: 'Argus', button: '' });
    assert.equal((await workPages()).length, 1);
    assert.equal((await notesOf(browser)).length, 0);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
    site.close();
  }
});

test('says how to allow the cover when Chrome blocks it, and alerts as usual', async () => {
  const browser = await launchChrome(WEBCAM, { blockPopups: true });
  try {
    const { page } = await openApp(browser, server.url);
    await setCoverUrl(page, ''); // tests stay off the network
    await page.$eval('#cover-item', (el) => { el.open = true; });
    await page.click('#alert-ch-cover'); // a real click opens one window, not two
    await waitForUi(page, () => document.getElementById('alert-cover-hint').textContent.includes('一律允許'), 5000);

    // Every question Puppeteer asks the page counts as a click, which would let the window through.
    await page.evaluate(() => { window.open = () => null; });
    await startDetecting(page);
    await waitForUi(page, () => document.documentElement.dataset.tone === 'face', 10_000);
    assert.equal((await notesOf(browser)).length, 0);
  } finally {
    await browser.close();
  }
});
