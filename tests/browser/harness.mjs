/**
 * Runs the real app in Chrome with a fake webcam. Needs Chrome installed and
 * the vendored assets in place (`npm install && npm run model:fetch`).
 */

import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const WEBCAM = fileURLToPath(new URL('../fixtures/webcam-person.mjpeg', import.meta.url));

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

export async function launchChrome() {
  return puppeteer.launch({
    channel: 'chrome',
    headless: true,
    args: [
      '--use-fake-ui-for-media-stream',
      '--use-fake-device-for-media-stream',
      `--use-file-for-fake-video-capture=${WEBCAM}`,
      '--mute-audio',
    ],
    // Puppeteer turns background throttling off; keep it on, like a user's browser.
    ignoreDefaultArgs: [
      '--disable-background-timer-throttling',
      '--disable-backgrounding-occluded-windows',
      '--disable-renderer-backgrounding',
    ],
  });
}

/** Open the app in a new tab and collect uncaught page errors. */
export async function openApp(browser, url) {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (err) => errors.push(err.message));
  await page.goto(url, { waitUntil: 'load' });
  return { page, errors };
}

export const readUi = (page) =>
  page.evaluate(() => ({
    status: document.getElementById('status').textContent,
    lamp: document.getElementById('presence-lamp').dataset.state,
    backend: document.getElementById('hud-backend').textContent,
  }));

/** Wait on a timer, because animation frames stop in hidden tabs. */
export const waitForUi = (page, predicate, timeout = 45_000) =>
  page.waitForFunction(predicate, { timeout, polling: 200 });
