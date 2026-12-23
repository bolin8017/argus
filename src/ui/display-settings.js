/**
 * How the page behaves for this user, persisted separately from alert settings.
 */

const STORAGE_KEY = 'argus.uiSettings.v1';

/**
 * @typedef {object} UiSettings
 * @property {boolean} autoStart start watching when the page opens
 * @property {boolean} setupDone the user has been through the first visit
 */

/** @type {UiSettings} */
export const DEFAULTS = {
  autoStart: false,
  setupDone: false,
};

/** @returns {UiSettings} */
export function loadUiSettings() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}');
    return {
      autoStart: typeof saved.autoStart === 'boolean' ? saved.autoStart : DEFAULTS.autoStart,
      setupDone: typeof saved.setupDone === 'boolean' ? saved.setupDone : DEFAULTS.setupDone,
    };
  } catch {
    return { ...DEFAULTS };
  }
}

/**
 * @param {Partial<UiSettings>} partial
 * @returns {UiSettings}
 */
export function saveUiSettings(partial) {
  const next = { ...loadUiSettings(), ...partial };
  localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  return next;
}
