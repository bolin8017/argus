/**
 * Presence alert settings — defaults, validation, localStorage persistence.
 */

import { DETECTOR_MIN_SCORE } from '../detector/yolo.js';

export const STORAGE_KEY = 'argus.alertSettings.v1';

export const ALERT_MODE_QUIET = 'quiet';
export const ALERT_MODE_STANDARD = 'standard';
export const ALERT_MODE_SENSITIVE = 'sensitive';
export const ALERT_MODE_CUSTOM = 'custom';

export const ALERT_PRESETS = {
  quiet: {
    enterMs: 500,
    minPersonCount: 1,
    useConfirmedOnly: false,
    minScore: 0.4,
    faceWindowMs: 3000,
    faceHits: 2,
    leaveMs: 3000,
    repeatIntervalSec: 30,
  },
  standard: {
    enterMs: 200,
    minPersonCount: 1,
    useConfirmedOnly: false,
    minScore: 0.35,
    faceWindowMs: 2000,
    faceHits: 2,
    leaveMs: 2000,
    repeatIntervalSec: 10,
  },
  sensitive: {
    enterMs: 0,
    minPersonCount: 1,
    useConfirmedOnly: false,
    minScore: 0.3,
    faceWindowMs: 1500,
    faceHits: 1,
    leaveMs: 1000,
    repeatIntervalSec: 5,
  },
};

export const ALERT_MODES = [
  ALERT_MODE_QUIET,
  ALERT_MODE_STANDARD,
  ALERT_MODE_SENSITIVE,
  ALERT_MODE_CUSTOM,
];

/**
 * @typedef {object} AlertSettings
 * @property {{ sound: boolean, notification: boolean, visual: boolean, cover: boolean }} channels
 * @property {'person' | 'face'} coverLevel what it takes to cover the browser
 * @property {string} coverUrl the page that covers it; empty means the notes
 * @property {'quiet' | 'standard' | 'sensitive' | 'custom'} alertMode
 * @property {number} enterMs how long someone must be seen before they count as present
 * @property {boolean} ignoreSelf leave the person nearest the camera out: that is the user
 * @property {number} minPersonCount
 * @property {number} repeatIntervalSec
 * @property {boolean} useConfirmedOnly
 * @property {number} minScore
 * @property {number} leaveMs how long nobody must be seen before the scene counts as empty
 * @property {number} faceWindowMs
 * @property {number} faceHits
 * @property {number} soundVolume
 */

const STANDARD_PRESET = ALERT_PRESETS.standard;

export const DEFAULTS = {
  channels: {
    sound: true,
    notification: false,
    visual: true,
    cover: false,
  },
  coverLevel: 'person',
  coverUrl: 'https://www.google.com/',
  alertMode: ALERT_MODE_STANDARD,
  ignoreSelf: true,
  enterMs: STANDARD_PRESET.enterMs,
  minPersonCount: STANDARD_PRESET.minPersonCount,
  repeatIntervalSec: STANDARD_PRESET.repeatIntervalSec,
  useConfirmedOnly: STANDARD_PRESET.useConfirmedOnly,
  minScore: STANDARD_PRESET.minScore,
  leaveMs: STANDARD_PRESET.leaveMs,
  faceWindowMs: STANDARD_PRESET.faceWindowMs,
  faceHits: STANDARD_PRESET.faceHits,
  soundVolume: 0.7,
};

/**
 * @returns {AlertSettings}
 */
export function loadSettings() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULTS, channels: { ...DEFAULTS.channels } };
    const parsed = JSON.parse(raw);
    return normalizeSettings(migrate(parsed));
  } catch {
    return { ...DEFAULTS, channels: { ...DEFAULTS.channels } };
  }
}

/**
 * @param {Partial<AlertSettings>} partial
 */
export function saveSettings(partial) {
  const next = normalizeSettings({ ...loadSettings(), ...partial });
  localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  return next;
}

/**
 * @param {unknown} raw
 * @returns {AlertSettings}
 */
export function normalizeSettings(raw) {
  const r = /** @type {Record<string, unknown>} */ (raw ?? {});
  const ch = /** @type {Record<string, unknown>} */ (r.channels ?? {});
  const requestedMode = typeof r.alertMode === 'string' ? r.alertMode : DEFAULTS.alertMode;
  const baseMode = isPresetMode(requestedMode) ? requestedMode : ALERT_MODE_CUSTOM;
  const preset = isPresetMode(baseMode) ? ALERT_PRESETS[baseMode] : DEFAULTS;

  const normalized = {
    channels: {
      sound: bool(ch.sound, DEFAULTS.channels.sound),
      notification: bool(ch.notification, DEFAULTS.channels.notification),
      visual: bool(ch.visual, DEFAULTS.channels.visual),
      cover: bool(ch.cover, DEFAULTS.channels.cover),
    },
    coverLevel: r.coverLevel === 'face' ? 'face' : DEFAULTS.coverLevel,
    coverUrl: typeof r.coverUrl === 'string' ? webAddress(r.coverUrl) : DEFAULTS.coverUrl,
    alertMode: baseMode,
    ignoreSelf: bool(r.ignoreSelf, DEFAULTS.ignoreSelf),
    enterMs: clampInt(r.enterMs, 0, 5000, preset.enterMs),
    minPersonCount: clampInt(r.minPersonCount, 1, 20, preset.minPersonCount),
    repeatIntervalSec: clampInt(r.repeatIntervalSec, 0, 300, preset.repeatIntervalSec),
    useConfirmedOnly: bool(r.useConfirmedOnly, preset.useConfirmedOnly),
    minScore: clampFloat(r.minScore, DETECTOR_MIN_SCORE, 1, preset.minScore),
    leaveMs: clampInt(r.leaveMs, 250, 30_000, preset.leaveMs),
    faceWindowMs: clampInt(r.faceWindowMs, 250, 10_000, preset.faceWindowMs),
    faceHits: clampInt(r.faceHits, 1, 20, preset.faceHits),
    soundVolume: clampFloat(r.soundVolume, 0, 1, DEFAULTS.soundVolume),
  };

  if (isPresetMode(baseMode) && hasAdvancedOverride(r, ALERT_PRESETS[baseMode], normalized)) {
    normalized.alertMode = ALERT_MODE_CUSTOM;
  }

  return normalized;
}

/**
 * Settings saved before `ignoreSelf` counted the user, so a minimum of two or
 * more people meant one fewer visitor.
 */
function migrate(saved) {
  if (saved.ignoreSelf !== undefined || !(saved.minPersonCount > 1)) return saved;
  return { ...saved, minPersonCount: saved.minPersonCount - 1 };
}

/** A web address as people type it, or '' when it is not one. */
function webAddress(v) {
  const text = typeof v === 'string' ? v.trim() : '';
  // Browsers would turn spaces into part of a host name; Node refuses them.
  if (!text || /\s/.test(text)) return '';
  try {
    const url = new URL(/^[a-z][a-z\d+.-]*:\/\//i.test(text) ? text : `https://${text}`);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : '';
  } catch {
    return '';
  }
}

function bool(v, fallback) {
  return typeof v === 'boolean' ? v : fallback;
}

function clampInt(v, min, max, fallback) {
  return Math.round(clampFloat(v, min, max, fallback));
}

function clampFloat(v, min, max, fallback) {
  const n = v == null || v === '' ? NaN : Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function isPresetMode(mode) {
  return mode === ALERT_MODE_QUIET || mode === ALERT_MODE_STANDARD || mode === ALERT_MODE_SENSITIVE;
}

function hasAdvancedOverride(raw, preset, normalized) {
  const keys = [
    'enterMs',
    'minPersonCount',
    'repeatIntervalSec',
    'useConfirmedOnly',
    'minScore',
    'leaveMs',
    'faceWindowMs',
    'faceHits',
  ];

  for (const key of keys) {
    if (!Object.prototype.hasOwnProperty.call(raw, key)) continue;
    if (normalized[key] !== preset[key]) return true;
  }

  return false;
}
