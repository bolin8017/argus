/**
 * Argus entry point.
 *
 * Wires the start button to the camera, the detection worker, the alert
 * coordinator and the overlay. Detection itself runs in src/worker/, so it goes
 * on while this page is hidden.
 *
 * The status line must never claim more than is true: when detection ends for
 * any reason other than the stop button, fail() says why.
 *
 * Mirror policy: the visible <video> is CSS-mirrored (transform: scaleX(-1)),
 * the model sees the original frame, and Overlay re-mirrors its draws so that
 * the boxes follow the human in the mirror. See ui/overlay.js for the math.
 */

import { DetectionEngine } from './worker/detection-engine.js';
import { Overlay, EMA } from './ui/overlay.js';
import { getPresenceCoordinator } from './presence/coordinator.js';
import {
  bindVideoPreviewToggle,
  isVideoPreviewVisible,
  setSettingsGetter,
} from './ui/display-settings.js';

const TITLE = document.title;

const presence = getPresenceCoordinator();
const getUiSettings = bindVideoPreviewToggle();
setSettingsGetter(getUiSettings);

const els = {
  video: /** @type {HTMLVideoElement} */ (document.getElementById('video')),
  canvas: /** @type {HTMLCanvasElement} */ (document.getElementById('overlay')),
  startBtn: /** @type {HTMLButtonElement} */ (document.getElementById('start')),
  stopBtn: /** @type {HTMLButtonElement} */ (document.getElementById('stop')),
  status: document.getElementById('status'),
    hud: {
      fps: document.getElementById('hud-fps'),
      detectMs: document.getElementById('hud-detect-ms'),
      faceMs: document.getElementById('hud-face-ms'),
      tracks: document.getElementById('hud-tracks'),
      backend: document.getElementById('hud-backend'),
    },
};

const state = {
  /** @type {MediaStream | null} */ stream: null,
  /** @type {Overlay | null} */ overlay: null,
  running: false,
  /** @type {import('./tracker/bytetrack-lite.js').Track[]} */ lastTracks: [],
};

const engine = new DetectionEngine({ onResult, onFailure: fail });

const ema = {
  fps: new EMA(0.1),
  detectMs: new EMA(0.1),
  faceMs: new EMA(0.1),
};
let lastResultMs = 0;

function setStatus(text, tone = 'info') {
  if (!els.status) return;
  els.status.textContent = text;
  els.status.dataset.tone = tone;
}

async function start() {
  els.startBtn.disabled = true;
  document.title = TITLE;
  // First, while the click still counts as a user gesture for audio and notifications.
  void presence.onSessionStart();

  setStatus('requesting webcam…');
  try {
    state.stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: {
        // 720p is plenty for a 640-input detector and gives the user a
        // comfortable preview without choking weaker laptops.
        width: { ideal: 1280 },
        height: { ideal: 720 },
        // Detection uses three frames a second; ten keep the preview watchable.
        frameRate: { ideal: 10 },
        facingMode: 'user',
      },
    });
  } catch (err) {
    console.error(err);
    endSession(`webcam unavailable: ${err.message ?? err}`, 'error');
    return;
  }

  const [track] = state.stream.getVideoTracks();
  try {
    els.video.srcObject = state.stream;
    await els.video.play();
    setStatus('loading models…');
    await engine.load();
  } catch (err) {
    console.error(err);
    endSession(`start failed: ${err.message ?? err}`, 'error');
    return;
  }
  if (track.readyState === 'ended') {
    fail('the camera was disconnected');
    return;
  }
  track.addEventListener('ended', () => {
    if (state.running && state.stream?.getVideoTracks()[0] === track) fail('the camera was disconnected');
  });

  if (els.hud.backend) els.hud.backend.textContent = engine.backend;
  state.overlay = new Overlay(els.canvas, { mirrored: true });
  state.overlay.resizeTo(els.video.videoWidth, els.video.videoHeight);

  state.running = true;
  els.stopBtn.disabled = false;
  setStatus(engine.keepsRunningHidden ? 'running' : 'running (pauses while this tab is hidden)', 'good');
  engine.start(els.video, track);
  showPauseInTitle();
  startHudTicker();
}

/** Release everything a session holds and show why it is over. */
function endSession(status, tone) {
  state.running = false;
  engine.stop();
  for (const t of state.stream?.getTracks() ?? []) t.stop();
  state.stream = null;
  els.video.srcObject = null;
  clearInterval(hudInterval);
  lastResultMs = 0;
  state.lastTracks = [];
  if (els.hud.tracks) els.hud.tracks.textContent = '0';
  state.overlay?.clear();
  presence.stop();
  els.stopBtn.disabled = true;
  els.startBtn.disabled = false;
  setStatus(status, tone);
}

/** Detection ended on its own. Say so everywhere the user might be looking. */
function fail(reason) {
  console.error('[app] detection ended:', reason);
  endSession(`detection stopped: ${reason}`, 'error');
  document.title = `偵測中斷 - ${TITLE}`;
  presence.reportFailure();
}

function onResult({ tracks, faces, detectMs, faceMs }) {
  const now = performance.now();
  if (lastResultMs) ema.fps.push(1000 / (now - lastResultMs));
  lastResultMs = now;
  ema.detectMs.push(detectMs);
  ema.faceMs.push(faceMs);
  state.lastTracks = tracks;

  let selfId = null;
  try {
    ({ selfId } = presence.tick(tracks, faces));
  } catch (err) {
    fail(`alerting failed: ${err.message ?? err}`);
    return;
  }

  if (isVideoPreviewVisible()) state.overlay?.drawTracks(tracks, faces, selfId);
  else state.overlay?.clear();
}

let hudInterval = 0;
function startHudTicker() {
  clearInterval(hudInterval);
  hudInterval = setInterval(() => {
    if (els.hud.fps) {
      const v = ema.fps.value;
      els.hud.fps.textContent = v == null ? '—' : v.toFixed(1);
    }
    if (els.hud.detectMs) {
      const v = ema.detectMs.value;
      els.hud.detectMs.textContent = v == null ? '—' : v.toFixed(1);
    }
    if (els.hud.faceMs) {
      const v = ema.faceMs.value;
      els.hud.faceMs.textContent = v == null ? '—' : v.toFixed(1);
    }
    if (els.hud.tracks) els.hud.tracks.textContent = String(state.lastTracks.length);
  }, 100);
}

els.startBtn?.addEventListener('click', () => {
  start().catch((err) => console.error('[app] start crashed:', err));
});
els.stopBtn?.addEventListener('click', () => endSession('stopped'));

// Without background frames, the tab title is the only place a hidden page can say it has paused.
function showPauseInTitle() {
  if (!state.running || engine.keepsRunningHidden) return;
  document.title = document.hidden ? `已暫停 - ${TITLE}` : TITLE;
}
document.addEventListener('visibilitychange', showPauseInTitle);

// Surface unhandled rejections in the UI so testers don't have to open devtools.
window.addEventListener('unhandledrejection', (e) => {
  setStatus(`unhandled: ${e.reason?.message ?? e.reason}`, 'error');
});
