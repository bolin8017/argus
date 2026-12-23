/**
 * Argus entry point.
 *
 * Wires the start button to the camera, the detection worker, the alert
 * coordinator, the status view and the overlay. Detection itself runs in src/worker/, so it goes
 * on while this page is hidden.
 *
 * The page must never claim more than is true: when detection ends for
 * any reason other than the stop button, fail() says why.
 *
 * Mirror policy: the visible <video> is CSS-mirrored (transform: scaleX(-1)),
 * the model sees the original frame, and Overlay re-mirrors its draws so that
 * the boxes follow the human in the mirror. See ui/overlay.js for the math.
 */

import { DetectionEngine } from './worker/detection-engine.js';
import { Overlay, EMA } from './ui/overlay.js';
import { cameraProblem, formatClock, formatDuration, problemFor } from './ui/messages.js';
import { StatusView } from './ui/status-view.js';
import { getPresenceCoordinator } from './presence/coordinator.js';
import { SessionLog } from './presence/session-log.js';
import {
  bindVideoPreviewToggle,
  isVideoPreviewVisible,
  loadUiSettings,
  saveUiSettings,
  setSettingsGetter,
} from './ui/display-settings.js';

const view = new StatusView();
const presence = getPresenceCoordinator(view);
const log = new SessionLog();
const getUiSettings = bindVideoPreviewToggle();
setSettingsGetter(getUiSettings);

const els = {
  video: /** @type {HTMLVideoElement} */ (document.getElementById('video')),
  canvas: /** @type {HTMLCanvasElement} */ (document.getElementById('overlay')),
  startBtn: /** @type {HTMLButtonElement} */ (document.getElementById('start')),
  stopBtn: /** @type {HTMLButtonElement} */ (document.getElementById('stop')),
  startNote: document.getElementById('start-note'),
  autoStart: /** @type {HTMLInputElement} */ (document.getElementById('auto-start')),
  cornerBtn: /** @type {HTMLButtonElement} */ (document.getElementById('corner-open')),
  previewBtn: /** @type {HTMLButtonElement} */ (document.getElementById('ui-show-video')),
  stage: /** @type {HTMLElement} */ (document.querySelector('.stage')),
  logFold: /** @type {HTMLDetailsElement} */ (document.getElementById('log-fold')),
  logList: document.getElementById('log-list'),
  logEmpty: document.getElementById('log-empty'),
  hud: {
    fps: document.getElementById('hud-fps'),
    detectMs: document.getElementById('hud-detect-ms'),
    faceMs: document.getElementById('hud-face-ms'),
    tracks: document.getElementById('hud-tracks'),
    backend: document.getElementById('hud-backend'),
    error: document.getElementById('hud-error'),
  },
};

const state = {
  /** @type {MediaStream | null} */ stream: null,
  /** @type {Overlay | null} */ overlay: null,
  running: false,
  /** @type {import('./tracker/bytetrack-lite.js').Track[]} */ lastTracks: [],
};

const AWAY_LABEL = '你不在時有人來過';

const engine = new DetectionEngine({ onResult, onFailure: fail });

const ema = {
  fps: new EMA(0.1),
  detectMs: new EMA(0.1),
  faceMs: new EMA(0.1),
};
let lastResultMs = 0;

/** Show the one button that makes sense now, and keep keyboard focus on it. */
function showButton(button) {
  const other = button === els.startBtn ? els.stopBtn : els.startBtn;
  const hadFocus = document.activeElement === other || document.activeElement === document.body;
  other.hidden = true;
  button.hidden = false;
  button.disabled = false;
  if (hadFocus) button.focus({ preventScroll: true });
}

async function start() {
  els.startBtn.disabled = true;
  els.startBtn.textContent = '準備中';
  els.startNote.hidden = true;
  view.setPhase('starting', { detail: '請在瀏覽器跳出的視窗裡允許使用攝影機。' });
  // First, while the click still counts as a user gesture for audio and notifications.
  void presence.onSessionStart();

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
    endWithProblem(cameraProblem(err), err);
    return;
  }

  // Without a click, Chrome allows sound only once the camera is on.
  void presence.sound.unlock();
  // Now, not when the models are ready: the user may be on another page by then.
  const cornerFollows = view.corner.follow();

  const [track] = state.stream.getVideoTracks();
  try {
    els.video.srcObject = state.stream;
    await els.video.play();
  } catch (err) {
    endWithProblem('camera-error', err);
    return;
  }
  els.stage.style.aspectRatio = `${els.video.videoWidth} / ${els.video.videoHeight}`;
  els.stage.classList.add('stage--live');

  view.setPhase('starting', { detail: '攝影機好了，正在準備約 16 MB 的偵測模型。' });
  try {
    await engine.load();
  } catch (err) {
    endWithProblem('models', err);
    return;
  }
  if (track.readyState === 'ended') {
    fail('camera-disconnected', 'the camera was disconnected');
    return;
  }
  track.addEventListener('ended', () => {
    if (state.running && state.stream?.getVideoTracks()[0] === track) {
      fail('camera-disconnected', 'the camera was disconnected');
    }
  });

  els.hud.backend.textContent = engine.backend;
  state.overlay = new Overlay(els.canvas, { mirrored: true });
  state.overlay.resizeTo(els.video.videoWidth, els.video.videoHeight);

  state.running = true;
  showButton(els.stopBtn);
  els.previewBtn.hidden = false;
  els.cornerBtn.hidden = !view.corner.supported;
  view.setPhase('watching', { detail: awayAdvice(cornerFollows) });
  engine.start(els.video, track);
  showPause();
  startHudTicker();
}

/** What happens when the user goes to look at something else. */
function awayAdvice(cornerFollows) {
  if (!engine.keepsRunningHidden) return '這個瀏覽器切到別的分頁會暫停偵測，請讓這個分頁留在最前面。';
  if (!cornerFollows) return '可以切到別的分頁，偵測會繼續。';
  return '去看別的網頁時，螢幕角落會出現小視窗告訴你狀況。瀏覽器第一次會問你，請選「每次造訪時允許」。';
}

/** Release everything a session holds. The caller says why it is over. */
function endSession() {
  state.running = false;
  engine.stop();
  for (const t of state.stream?.getTracks() ?? []) t.stop();
  state.stream = null;
  els.video.srcObject = null;
  els.stage.classList.remove('stage--live');
  clearInterval(hudInterval);
  lastResultMs = 0;
  state.lastTracks = [];
  els.hud.tracks.textContent = '0';
  state.overlay?.clear();
  presence.stop();
  view.corner.unfollow();
  els.previewBtn.hidden = true;
  els.cornerBtn.hidden = true;
  if (log.update('none', '', Date.now())) renderLog();
  showPause();
}

/** @param {import('./ui/messages.js').ProblemCause} cause */
function endWithProblem(cause, err) {
  console.error('[app]', cause, err);
  endSession();
  els.hud.error.textContent = String(err?.message ?? err);
  els.startBtn.textContent = '重新開始';
  showButton(els.startBtn);
  const { headline, help } = problemFor(cause);
  view.setPhase('failed', { headline, detail: help });
}

/** Detection ended on its own. Say so everywhere the user might be looking. */
function fail(cause, message) {
  endWithProblem(cause, message);
  log.addFailure('偵測中斷', Date.now());
  renderLog();
  presence.reportFailure();
}

function onResult({ tracks, faces, detectMs, faceMs }) {
  const now = performance.now();
  if (lastResultMs) ema.fps.push(1000 / (now - lastResultMs));
  lastResultMs = now;
  ema.detectMs.push(detectMs);
  ema.faceMs.push(faceMs);
  state.lastTracks = tracks;

  let seen;
  try {
    seen = presence.tick(tracks, faces);
  } catch (err) {
    fail('crash', `alerting failed: ${err.message ?? err}`);
    return;
  }

  if (log.update(seen.level, seen.label, Date.now())) renderLog();
  if (seen.awayVisit) {
    log.addAwayVisit(AWAY_LABEL, seen.awayVisit);
    renderLog();
    showAwayVisit();
  }
  if (isVideoPreviewVisible()) {
    state.overlay?.drawPeople(tracks, {
      selfId: seen.selfId,
      faceIds: new Set(faces.map((face) => face.trackId)),
    });
  } else state.overlay?.clear();
}

/** In the corner window, or right in the log when the user can see this page. */
function showAwayVisit() {
  if (!document.hidden) els.logFold.open = true;
  view.setNotice(document.hidden ? AWAY_LABEL : '');
}

function renderLog() {
  els.logEmpty.hidden = log.entries.length > 0;
  els.logList.hidden = log.entries.length === 0;
  els.logList.replaceChildren(
    ...log.entries.map(({ label, level, start: from, end }) => {
      const item = document.createElement('li');
      item.dataset.level = level;
      const stay = end === null ? '還在' : level === 'failed' ? '' : formatDuration(end - from);
      for (const [name, text] of [['log-when', formatClock(from)], ['log-what', label], ['log-stay', stay]]) {
        const cell = document.createElement('span');
        cell.className = name;
        cell.textContent = text;
        item.append(cell);
      }
      return item;
    }),
  );
}

let hudInterval = 0;
function startHudTicker() {
  clearInterval(hudInterval);
  hudInterval = setInterval(() => {
    view.renderDetail();
    els.hud.fps.textContent = (ema.fps.value ?? 0).toFixed(1);
    els.hud.detectMs.textContent = (ema.detectMs.value ?? 0).toFixed(1);
    els.hud.faceMs.textContent = (ema.faceMs.value ?? 0).toFixed(1);
    els.hud.tracks.textContent = String(state.lastTracks.length);
  }, 250);
}

function startNow() {
  start().catch((err) => console.error('[app] start crashed:', err));
}

els.startBtn?.addEventListener('click', startNow);
els.stopBtn?.addEventListener('click', () => {
  endSession();
  view.corner.close();
  els.startBtn.textContent = '開始看守';
  showButton(els.startBtn);
  view.setPhase('idle');
});

els.cornerBtn.addEventListener('click', () => void view.corner.open());

function showPause() {
  view.setPaused(state.running && !engine.keepsRunningHidden && document.hidden);
}
document.addEventListener('visibilitychange', () => {
  showPause();
  if (view.notice) showAwayVisit();
});

// Keep errors nobody caught where a tester can read them without devtools.
window.addEventListener('unhandledrejection', (e) => {
  els.hud.error.textContent = String(e.reason?.message ?? e.reason);
});

els.autoStart.checked = loadUiSettings().autoStart;
els.autoStart.addEventListener('change', () => saveUiSettings({ autoStart: els.autoStart.checked }));
if (els.autoStart.checked) startNow();
