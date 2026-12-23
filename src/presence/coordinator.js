/**
 * Presence alert coordinator — wires settings, state machine, and channels.
 */

import { loadSettings, saveSettings, DEFAULTS, ALERT_MODE_CUSTOM, ALERT_PRESETS } from './settings.js';
import { PresenceState, boxArea, meetsPersonThreshold, nearestPerson, trackCountsAsPerson } from './state.js';
import { AwayWatch } from './away.js';
import { FacePresenceState } from './face-state.js';
import {
  ALERT_FACE,
  ALERT_LABELS,
  ALERT_NONE,
  ALERT_PERSON,
  AlertLevelState,
  OTHERS_LABELS,
  shouldSuppressPersonAlert,
} from './alert-level.js';
import { SoundChannel } from './channels/sound.js';
import { CoverChannel } from './channels/cover.js';
import {
  fireNotification,
  getNotificationPermission,
  requestNotificationPermission,
} from './channels/notification.js';

const FAILURE_LABEL = '偵測中斷';
const PERMISSION_HINTS = {
  granted: '',
  default: '開啟時瀏覽器會問你要不要允許。',
  denied: '瀏覽器擋住了通知。點網址列左邊的圖示，把通知改成允許，再重新整理。',
  unsupported: '這個瀏覽器不支援系統通知，請改用提示音或變色。',
};
const COVER_BLOCKED_HINT =
  'Chrome 擋住了自動跳出的視窗。點網址列右邊「已封鎖彈出式視窗」的圖示，選「一律允許」，再按「試試看」。';
const COVER_BAD_URL = '這不是網址，請填像 https://example.com 這樣的網址，或留空改用筆記。';
/** How long a rehearsed alert stays on screen. */
const TRY_MS = 3000;

export class PresenceCoordinator {
  /** @param {import('../ui/status-view.js').StatusView | null} [visual] */
  constructor(visual = null) {
    /** @type {import('./settings.js').AlertSettings} */ this.settings = loadSettings();
    this.state = new PresenceState();
    this.faceState = new FacePresenceState();
    this.alertState = new AlertLevelState();
    this.awayWatch = new AwayWatch();
    this.sound = new SoundChannel();
    this.cover = new CoverChannel();
    this.visual = visual;
    this._tryTimer = 0;
    /** What is really there, whatever is on screen. */ this._level = ALERT_NONE;
    /** How this visit is kept calm, until the visitor leaves. */ this._hush = '';
    this._coverTried = false;
    this._alerted = false;
    this._running = false;
    this._uiBound = false;
    if (visual) {
      visual.onAcknowledge = () => this.acknowledge();
      visual.onUncover = () => {
        this.cover.close();
        this._show(this._level);
      };
    }
  }

  /** Bind alert settings panel; safe to call once on load. */
  bindUI() {
    if (this._uiBound) return;
    this._uiBound = true;
    const panel = document.getElementById('alert-settings');
    if (!panel) return;

    const chSound = /** @type {HTMLInputElement | null} */ (document.getElementById('alert-ch-sound'));
    const chNotif = /** @type {HTMLInputElement | null} */ (document.getElementById('alert-ch-notification'));
    const chVisual = /** @type {HTMLInputElement | null} */ (document.getElementById('alert-ch-visual'));
    const chCover = /** @type {HTMLInputElement | null} */ (document.getElementById('alert-ch-cover'));
    const coverLevel = /** @type {HTMLSelectElement | null} */ (document.getElementById('alert-cover-level'));
    const coverUrl = /** @type {HTMLInputElement | null} */ (document.getElementById('alert-cover-url'));
    const coverExtras = document.getElementById('alert-cover-extras');
    const ignoreSelf = /** @type {HTMLInputElement | null} */ (document.getElementById('alert-ignore-self'));
    const modes = /** @type {NodeListOf<HTMLInputElement>} */ (panel.querySelectorAll('[name="alert-mode"]'));
    const customMode = document.getElementById('alert-mode-custom');
    const enter = /** @type {HTMLInputElement | null} */ (document.getElementById('alert-enter'));
    const minPersons = /** @type {HTMLInputElement | null} */ (document.getElementById('alert-min-persons'));
    const interval = /** @type {HTMLInputElement | null} */ (document.getElementById('alert-interval'));
    const confirmedOnly = /** @type {HTMLInputElement | null} */ (
      document.getElementById('alert-confirmed-only')
    );
    const minScore = /** @type {HTMLInputElement | null} */ (document.getElementById('alert-min-score'));
    const leave = /** @type {HTMLInputElement | null} */ (document.getElementById('alert-leave'));
    const faceWindow = /** @type {HTMLInputElement | null} */ (document.getElementById('alert-face-window'));
    const faceHits = /** @type {HTMLInputElement | null} */ (document.getElementById('alert-face-hits'));
    const volume = /** @type {HTMLInputElement | null} */ (document.getElementById('alert-volume'));
    const soundExtras = document.getElementById('alert-sound-extras');

    for (const el of panel.querySelectorAll('[data-preset]')) {
      el.textContent = describePreset(ALERT_PRESETS[el.dataset.preset]);
    }
    panel.addEventListener('submit', (e) => e.preventDefault());

    const applyToForm = () => {
      const s = this.settings;
      if (chSound) chSound.checked = s.channels.sound;
      if (chNotif) chNotif.checked = s.channels.notification;
      if (chVisual) chVisual.checked = s.channels.visual;
      if (chCover) chCover.checked = s.channels.cover;
      if (coverLevel) coverLevel.value = s.coverLevel;
      if (coverUrl) coverUrl.value = s.coverUrl;
      if (coverExtras) coverExtras.hidden = !s.channels.cover;
      if (ignoreSelf) ignoreSelf.checked = s.ignoreSelf;
      for (const radio of modes) radio.checked = radio.value === s.alertMode;
      if (customMode) customMode.hidden = s.alertMode !== ALERT_MODE_CUSTOM;
      if (enter) enter.value = String(s.enterMs / 1000);
      if (minPersons) minPersons.value = String(s.minPersonCount);
      if (interval) interval.value = String(s.repeatIntervalSec);
      if (confirmedOnly) confirmedOnly.checked = s.useConfirmedOnly;
      if (minScore) minScore.value = String(Math.round(s.minScore * 100));
      if (leave) leave.value = String(s.leaveMs / 1000);
      if (faceWindow) faceWindow.value = String(s.faceWindowMs / 1000);
      if (faceHits) faceHits.value = String(s.faceHits);
      if (volume) volume.value = String(s.soundVolume);
      if (soundExtras) soundExtras.hidden = !s.channels.sound;
      this._refreshPermission();
    };

    const persist = (partial) => {
      this.settings = saveSettings(partial);
      applyToForm();
    };

    chSound?.addEventListener('change', () => {
      persist({ channels: { ...this.settings.channels, sound: chSound.checked } });
    });
    chNotif?.addEventListener('change', async () => {
      const enabled = chNotif.checked;
      persist({ channels: { ...this.settings.channels, notification: enabled } });
      if (enabled && getNotificationPermission() === 'default') {
        await requestNotificationPermission();
        this._refreshPermission();
      }
    });
    chVisual?.addEventListener('change', () => {
      persist({ channels: { ...this.settings.channels, visual: chVisual.checked } });
    });
    chCover?.addEventListener('change', () => {
      persist({ channels: { ...this.settings.channels, cover: chCover.checked } });
      if (chCover.checked) this._probeCover();
    });
    coverLevel?.addEventListener('change', () => persist({ coverLevel: coverLevel.value }));
    coverUrl?.addEventListener('change', () => {
      const typed = coverUrl.value;
      persist({ coverUrl: typed });
      const bad = typed.trim() !== '' && this.settings.coverUrl === '';
      if (bad) coverUrl.value = typed; // leave it there to be corrected
      coverUrl.setCustomValidity(bad ? COVER_BAD_URL : '');
      coverUrl.reportValidity();
    });
    document.getElementById('alert-cover-try')?.addEventListener('click', () => this._probeCover());
    ignoreSelf?.addEventListener('change', () => {
      persist({ ignoreSelf: ignoreSelf.checked });
      this.awayWatch.reset();
      if (!this._running) this._clearVisual();
    });
    for (const radio of modes) {
      radio.addEventListener('change', () => {
        persist({ alertMode: radio.value, ...ALERT_PRESETS[radio.value] });
      });
    }
    // Number fields pass raw text: normalizeSettings() turns an empty field into the default.
    enter?.addEventListener('change', () => {
      persist({ alertMode: 'custom', enterMs: scaled(enter, 1000) });
    });
    minPersons?.addEventListener('change', () => {
      persist({ alertMode: 'custom', minPersonCount: minPersons.value });
    });
    interval?.addEventListener('change', () => {
      persist({ alertMode: 'custom', repeatIntervalSec: interval.value });
    });
    confirmedOnly?.addEventListener('change', () => {
      persist({ alertMode: 'custom', useConfirmedOnly: confirmedOnly.checked });
    });
    minScore?.addEventListener('change', () => {
      persist({ alertMode: 'custom', minScore: scaled(minScore, 0.01) });
    });
    leave?.addEventListener('change', () => {
      persist({ alertMode: 'custom', leaveMs: scaled(leave, 1000) });
    });
    faceWindow?.addEventListener('change', () => {
      persist({ alertMode: 'custom', faceWindowMs: scaled(faceWindow, 1000) });
    });
    faceHits?.addEventListener('change', () => {
      persist({ alertMode: 'custom', faceHits: faceHits.value });
    });
    volume?.addEventListener('input', () => {
      persist({ soundVolume: Number(volume.value) });
    });

    for (const button of panel.querySelectorAll('[data-try]')) {
      button.addEventListener('click', () => this.tryAlert(button.dataset.try));
    }

    applyToForm();
    this._clearVisual();
  }

  _refreshPermission() {
    const hint = document.getElementById('alert-notif-hint');
    if (hint) hint.textContent = PERMISSION_HINTS[getNotificationPermission()];
  }

  _probeCover() {
    this._showCoverHint(!this.cover.probe(this.settings.coverUrl));
  }

  _showCoverHint(blocked) {
    const hint = document.getElementById('alert-cover-hint');
    if (hint) hint.textContent = blocked ? COVER_BLOCKED_HINT : '';
  }

  /** Call directly from the Start click, so audio and notifications can be unlocked. */
  async onSessionStart() {
    this._running = true;
    this._clearVisual();
    await this.sound.unlock();
    if (this.settings.channels.notification && getNotificationPermission() === 'default') {
      await requestNotificationPermission();
    }
    this._refreshPermission();
  }

  /**
   * @param {import('../tracker/bytetrack-lite.js').Track[]} tracks
   * @param {import('../pipeline/face.js').Face[]} faces
   * @returns {{ level: 'none' | 'person' | 'face', label: string, counted: import('../tracker/bytetrack-lite.js').Track[], selfId: number | null, awayVisit: { start: number, end: number } | null }}
   *   `counted` are the people who can raise an alert; `selfId` is the track left out as the user;
   *   `awayVisit` has just ended, at the desk of a user who was away
   */
  tick(tracks, faces = []) {
    if (!this._running) {
      return { level: ALERT_NONE, label: this._label(ALERT_NONE), counted: [], selfId: null, awayVisit: null };
    }

    const nowMs = performance.now();
    const people = tracks.filter((track) => trackCountsAsPerson(track, this.settings));
    const self = this.settings.ignoreSelf ? nearestPerson(people) : null;
    const counted = people.filter((track) => track !== self);
    // Only a camera that faces the user knows whether they are there.
    const awayVisit = this.settings.ignoreSelf ? this.awayWatch.tick(self ? boxArea(self) : 0, Date.now()) : null;
    const personThresholdMet = meetsPersonThreshold(counted, this.settings);
    const personResult = this.state.tick(counted, this.settings, nowMs);
    const qualifyingTrackIds = new Set(counted.map((track) => track.id));
    const faceResult = this.faceState.tick(
      faces,
      qualifyingTrackIds,
      this.settings,
      nowMs,
      personThresholdMet,
    );
    const actualLevel = !personResult.present
      ? ALERT_NONE
      : faceResult.present
        ? ALERT_FACE
        : ALERT_PERSON;
    const firingLevel = shouldSuppressPersonAlert(
      this.alertState.level,
      actualLevel,
      faceResult.pending,
      nowMs - personResult.presentSinceMs,
      this.settings.faceWindowMs,
    )
      ? ALERT_NONE
      : actualLevel;
    this._level = actualLevel;
    if (actualLevel === ALERT_NONE) {
      this._hush = '';
      this._coverTried = false;
      this._alerted = false;
    } else if (this._shouldCover(actualLevel)) this._coverBrowser();
    // Closing the notes while the visitor is still there means the user has seen them.
    if (this._hush === 'covered' && this.cover.wasClosed) this._hush = 'quiet';
    const alertResult = this.alertState.tick(firingLevel, this.settings, nowMs);
    // The first alert always goes out: another program may hide the notes, and Chrome cannot tell.
    const alerting = alertResult.fire && (this._hush === '' || (this._hush === 'covered' && !this._alerted));
    if (alerting) this._alerted = true;

    // A real alert takes over from one being tried.
    if (alerting) this._endTry();
    if (!this._tryTimer) this._show(actualLevel);

    if (alerting) this._fireChannels(alertResult.level, this._label(alertResult.level));
    return { level: actualLevel, label: this._label(actualLevel), counted, selfId: self?.id ?? null, awayVisit };
  }

  /** The user has seen the visitor: stay calm until they leave. */
  acknowledge() {
    if (this._level === ALERT_NONE) return;
    this._hush = 'quiet';
    this._show(this._level);
  }

  /** Once per visit, because the user may have gone back to their own screen on purpose. */
  _shouldCover(level) {
    const { channels, coverLevel } = this.settings;
    if (!channels.cover || this._hush || this._coverTried) return false;
    return level === ALERT_FACE || coverLevel === ALERT_PERSON;
  }

  _coverBrowser() {
    this._coverTried = true;
    const covered = this.cover.open(this.settings.coverUrl);
    this._showCoverHint(!covered);
    if (covered) this._hush = 'covered';
  }

  _label(level) {
    return (this.settings.ignoreSelf ? OTHERS_LABELS : ALERT_LABELS)[level];
  }

  _show(level, opts = {}) {
    this.visual.setState(level, this._label(level), {
      colored: this.settings.channels.visual,
      hush: this._hush,
      coverOpen: this.cover.isOpen,
      ...opts,
    });
  }

  _clearVisual() {
    this._endTry();
    this._level = ALERT_NONE;
    this._hush = '';
    this._coverTried = false;
    this._alerted = false;
    this._show(ALERT_NONE);
  }

  _endTry() {
    clearTimeout(this._tryTimer);
    this._tryTimer = 0;
  }

  /**
   * Fire one alert through the enabled channels, so it can be tried without a visitor.
   * @param {'person' | 'face'} level
   */
  async tryAlert(level) {
    this._show(level, { trying: true });
    this._endTry();
    this._tryTimer = setTimeout(() => {
      this._endTry();
      this._show(this._level);
    }, TRY_MS);
    // Last, because this never settles where the browser cannot open an audio device.
    await this.sound.unlock();
    this._fireChannels(level, this._label(level));
  }

  _fireChannels(level, label) {
    const { channels, soundVolume } = this.settings;
    if (channels.sound) this.sound.play(soundVolume, level);
    if (channels.notification) fireNotification(label);
  }

  stop() {
    this._running = false;
    this.state.reset();
    this.faceState.reset();
    this.alertState.reset();
    this.awayWatch.reset();
    this._clearVisual();
  }

  /** Detection ended on its own: tell the user once through every enabled channel. */
  reportFailure() {
    this.visual.setState('failed', FAILURE_LABEL);
    this._fireChannels('failed', FAILURE_LABEL);
  }

  resetToDefaults() {
    this.settings = saveSettings({ ...DEFAULTS, channels: { ...DEFAULTS.channels } });
  }
}

/** A number field in the unit it is stored in. An empty field stays empty, which means the default. */
function scaled(input, factor) {
  return input.value === '' ? '' : Number(input.value) * factor;
}

/** @param {typeof ALERT_PRESETS.quiet} preset */
function describePreset({ enterMs, repeatIntervalSec }) {
  const first = enterMs ? `出現 ${enterMs / 1000} 秒後提醒` : '一出現就提醒';
  return `${first}，人還在就每 ${repeatIntervalSec} 秒再提醒`;
}

/** @type {PresenceCoordinator | null} */
let _singleton = null;

/** @param {import('../ui/status-view.js').StatusView} visual */
export function getPresenceCoordinator(visual) {
  if (!_singleton) {
    _singleton = new PresenceCoordinator(visual);
    _singleton.bindUI();
  }
  return _singleton;
}
