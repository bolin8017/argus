/**
 * Runs the real app in Chrome with a fake webcam. Needs Chrome installed and
 * the vendored assets in place (`npm install && npm run model:fetch`).
 */

import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));

export async function startServer() {
  const child = spawn(process.execPath, ['server.mjs'], {
    cwd: ROOT,
    env: { ...process.env, PORT: '8790' },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  const [line] = await once(child.stdout, 'data');
  const url = /http:\/\/localhost:\d+/.exec(String(line))?.[0];
  if (!url) throw new Error(`dev server did not report a URL: ${line}`);
  return { url, stop: () => child.kill() };
}

/**
 * @param {string} [webcam] file in tests/fixtures/ that plays as the webcam
 * @param {{ blockPopups?: boolean }} [opts] Puppeteer allows pop-ups; Chrome blocks them until the user allows them
 */
export async function launchChrome(webcam = 'webcam-person.mjpeg', { blockPopups = false } = {}) {
  const video = fileURLToPath(new URL(`../fixtures/${webcam}`, import.meta.url));
  return puppeteer.launch({
    channel: 'chrome',
    headless: true,
    args: [
      '--use-fake-ui-for-media-stream',
      '--use-fake-device-for-media-stream',
      `--use-file-for-fake-video-capture=${video}`,
      '--mute-audio',
    ],
    // Puppeteer turns background throttling off; keep it on, like a user's browser.
    ignoreDefaultArgs: [
      '--disable-background-timer-throttling',
      '--disable-backgrounding-occluded-windows',
      '--disable-renderer-backgrounding',
      ...(blockPopups ? ['--disable-popup-blocking'] : []),
    ],
  });
}

/**
 * Open the app in a new tab and collect uncaught page errors.
 * `window.__workers` and `window.__results` count workers and detection results.
 * @param {string | (() => void)} [setup] runs in the page before any app code
 * @param {{ firstVisit?: boolean }} [opts] otherwise the user has been through the setup
 */
export async function openApp(browser, url, setup, { firstVisit = false } = {}) {
  const page = await browser.newPage();
  await page.evaluateOnNewDocument(() => {
    localStorage.clear(); // settings changed by an earlier test
    window.__workers = 0;
    window.__results = 0;
    window.Worker = class extends Worker {
      constructor(...args) {
        super(...args);
        window.__workers += 1;
        this.addEventListener('message', (e) => {
          if (e.data?.type === 'result') window.__results += 1;
        });
      }
    };
  });
  if (!firstVisit) {
    await page.evaluateOnNewDocument(() => {
      localStorage.setItem('argus.uiSettings.v1', JSON.stringify({ setupDone: true }));
    });
  }
  if (setup) await page.evaluateOnNewDocument(setup);
  const errors = [];
  page.on('pageerror', (err) => errors.push(err.message));
  await page.goto(url, { waitUntil: 'load' });
  return { page, errors };
}

export const readUi = (page) =>
  page.evaluate(() => ({
    phase: document.documentElement.dataset.phase,
    level: document.documentElement.dataset.level,
    tone: document.documentElement.dataset.tone,
    headline: document.getElementById('headline').textContent,
    detail: document.getElementById('detail').textContent,
    error: document.getElementById('hud-error').textContent,
    log: [...document.querySelectorAll('#log-list .log-what')].map((el) => el.textContent),
    backend: document.getElementById('hud-backend').textContent,
    tracks: document.getElementById('hud-tracks').textContent,
    canStart: !document.getElementById('start').disabled && !document.getElementById('start').hidden,
    title: document.title,
    hidden: document.hidden,
    workers: window.__workers,
    results: window.__results,
  }));

/** Click in the page: a real mouse click waits for rendering, which hidden tabs do not do. */
export const click = (page, selector) => page.$eval(selector, (el) => el.click());

export async function startDetecting(page) {
  const before = (await readUi(page)).results;
  await click(page, '#start');
  await page.waitForFunction((n) => window.__results > n + 3, { timeout: 45_000, polling: 200 }, before);
}

/** What the corner window shows, or null while it is closed. */
export const readCorner = (page) =>
  page.evaluate(() => {
    const body = window.documentPictureInPicture.window?.document.body;
    if (!body) return null;
    const button = body.querySelector('button');
    return {
      tone: body.dataset.tone,
      text: body.querySelector('p').textContent,
      button: button.hidden ? '' : button.textContent,
    };
  });

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Wait on a timer, because animation frames stop in hidden tabs. */
export const waitForUi = (page, predicate, timeout = 45_000) =>
  page.waitForFunction(predicate, { timeout, polling: 200 });

/** Put another tab in front of `page` while `fn` runs. */
export async function whileHidden(page, fn) {
  const other = await page.browser().newPage();
  await other.bringToFront();
  await waitForUi(page, () => document.hidden, 5000);
  await fn();
  await other.close();
  await page.bringToFront();
}
