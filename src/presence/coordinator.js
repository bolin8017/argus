/**
 * Presence alert coordinator — wires settings, state machine, and channels.
 */

import { loadSettings, saveSettings, DEFAULTS, ALERT_PRESETS } from './settings.js';
import { PresenceState, meetsPersonThreshold, nearestPerson, trackCountsAsPerson } from './state.js';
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
import {
  fireNotification,
  getNotificationPermission,
  permissionLabelZh,
  requestNotificationPermission,
} from './channels/notification.js';
import { VisualChannel } from './channels/visual.js';

const FAILURE_LABEL = '偵測中斷';

export class PresenceCoordinator {
  constructor() {
    /** @type {import('./settings.js').AlertSettings} */ this.settings = loadSettings();
    this.state = new PresenceState();
    this.faceState = new FacePresenceState();
    this.alertState = new AlertLevelState();
    this.sound = new SoundChannel();
    this.visual = new VisualChannel({
      stage: document.querySelector('.stage'),
      lamp: document.getElementById('presence-lamp'),
      text: document.querySelector('#presence-lamp .label'),
    });
    this._running = false;
    this._uiBound = false;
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
    const ignoreSelf = /** @type {HTMLInputElement | null} */ (document.getElementById('alert-ignore-self'));
    const mode = /** @type {HTMLSelectElement | null} */ (document.getElementById('alert-mode'));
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
    const testBtn = document.getElementById('alert-test-sound');
    const testEvent = /** @type {HTMLSelectElement | null} */ (document.getElementById('alert-test-event'));
    const advToggle = document.getElementById('alert-advanced-toggle');
    const advPanel = document.getElementById('alert-advanced');
    const soundExtras = document.getElementById('alert-sound-extras');
    const notifHint = document.getElementById('alert-notif-hint');

    const applyToForm = () => {
      const s = this.settings;
      if (chSound) chSound.checked = s.channels.sound;
      if (chNotif) chNotif.checked = s.channels.notification;
      if (chVisual) chVisual.checked = s.channels.visual;
      if (ignoreSelf) ignoreSelf.checked = s.ignoreSelf;
      if (mode) mode.value = s.alertMode;
      if (enter) enter.value = String(s.enterMs);
      if (minPersons) minPersons.value = String(s.minPersonCount);
      if (interval) interval.value = String(s.repeatIntervalSec);
      if (confirmedOnly) confirmedOnly.checked = s.useConfirmedOnly;
      if (minScore) minScore.value = String(s.minScore);
      if (leave) leave.value = String(s.leaveMs);
      if (faceWindow) faceWindow.value = String(s.faceWindowMs);
      if (faceHits) faceHits.value = String(s.faceHits);
      if (volume) volume.value = String(s.soundVolume);
      if (soundExtras) soundExtras.hidden = !s.channels.sound;
      this._refreshStatus(notifHint);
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
        this._refreshStatus(notifHint);
      }
    });
    chVisual?.addEventListener('change', () => {
      persist({ channels: { ...this.settings.channels, visual: chVisual.checked } });
    });
    ignoreSelf?.addEventListener('change', () => {
      persist({ ignoreSelf: ignoreSelf.checked });
      if (!this._running) this._clearVisual();
    });
    mode?.addEventListener('change', () => {
      const selected = mode.value;
      const preset = ALERT_PRESETS[selected];
      if (preset) {
        persist({ alertMode: selected, ...preset });
      } else {
        persist({ alertMode: 'custom' });
      }
    });
    // Number fields pass raw text: normalizeSettings() turns an empty field into the default.
    enter?.addEventListener('change', () => {
      persist({ alertMode: 'custom', enterMs: enter.value });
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
      persist({ alertMode: 'custom', minScore: minScore.value });
    });
    leave?.addEventListener('change', () => {
      persist({ alertMode: 'custom', leaveMs: leave.value });
    });
    faceWindow?.addEventListener('change', () => {
      persist({ alertMode: 'custom', faceWindowMs: faceWindow.value });
    });
    faceHits?.addEventListener('change', () => {
      persist({ alertMode: 'custom', faceHits: faceHits.value });
    });
    volume?.addEventListener('input', () => {
      persist({ soundVolume: Number(volume.value) });
    });

    testBtn?.addEventListener('click', async () => {
      await this.sound.unlock();
      const level = testEvent?.value === 'face' ? 'face' : 'person';
      this.sound.play(this.settings.soundVolume, level);
      this._refreshStatus();
    });

    advToggle?.addEventListener('click', () => {
      const open = advPanel?.hidden ?? true;
      if (advPanel) advPanel.hidden = !open;
      advToggle.setAttribute('aria-expanded', open ? 'true' : 'false');
    });

    applyToForm();
    this._clearVisual();
  }

  _refreshStatus(notifHint = null) {
    const permEl = document.getElementById('alert-notif-perm');
    const audioEl = document.getElementById('alert-audio-status');
    const perm = getNotificationPermission();
    if (permEl) permEl.textContent = permissionLabelZh(perm);
    if (audioEl) audioEl.textContent = this.sound.isUnlocked() ? '已解鎖' : '未解鎖';

    const hint = notifHint ?? document.getElementById('alert-notif-hint');
    if (hint) {
      const want = this.settings.channels.notification;
      hint.hidden = !want || perm !== 'denied';
    }
  }

  /** Call directly from the Start click, so audio and notifications can be unlocked. */
  async onSessionStart() {
    this._running = true;
    this._clearVisual();
    await this.sound.unlock();
    if (this.settings.channels.notification && getNotificationPermission() === 'default') {
      await requestNotificationPermission();
    }
    this._refreshStatus();
  }

  /**
   * @param {import('../tracker/bytetrack-lite.js').Track[]} tracks
   * @param {import('../pipeline/face.js').Face[]} faces
   * @returns {{ selfId: number | null }} the track left out as the user
   */
  tick(tracks, faces = []) {
    if (!this._running) return { selfId: null };

    const nowMs = performance.now();
    const people = tracks.filter((track) => trackCountsAsPerson(track, this.settings));
    const self = this.settings.ignoreSelf ? nearestPerson(people) : null;
    const counted = people.filter((track) => track !== self);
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
    const alertResult = this.alertState.tick(firingLevel, this.settings, nowMs);

    if (this.settings.channels.visual) {
      this.visual.setState(actualLevel, this._label(actualLevel));
    } else {
      this._clearVisual();
    }

    if (alertResult.fire) this._fireChannels(alertResult.level, this._label(alertResult.level));
    return { selfId: self?.id ?? null };
  }

  _label(level) {
    return (this.settings.ignoreSelf ? OTHERS_LABELS : ALERT_LABELS)[level];
  }

  _clearVisual() {
    this.visual.setState(ALERT_NONE, this._label(ALERT_NONE));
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
    this._clearVisual();
  }

  /** Detection ended on its own: tell the user once through every enabled channel. */
  reportFailure() {
    if (this.settings.channels.visual) this.visual.setState('failed', FAILURE_LABEL);
    this._fireChannels('failed', FAILURE_LABEL);
  }

  resetToDefaults() {
    this.settings = saveSettings({ ...DEFAULTS, channels: { ...DEFAULTS.channels } });
  }
}

/** @type {PresenceCoordinator | null} */
let _singleton = null;

export function getPresenceCoordinator() {
  if (!_singleton) {
    _singleton = new PresenceCoordinator();
    _singleton.bindUI();
  }
  return _singleton;
}
