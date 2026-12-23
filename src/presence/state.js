/**
 * Presence state machine: a person counts as present after being seen for
 * `enterMs`, and as gone only after being unseen for `leaveMs`. Both are times,
 * so a preset behaves the same on fast and slow devices.
 */

export class PresenceState {
  constructor() {
    this.reset();
  }

  reset() {
    this.present = false;
    /** When the current presence began. @type {number} */ this.presentSinceMs = 0;
    /** Start of the unbroken sighting while absent. @type {number | null} */ this.seenSinceMs = null;
    /** @type {number} */ this.lastSeenMs = 0;
  }

  /**
   * @param {import('../tracker/bytetrack-lite.js').Track[]} tracks
   * @param {import('./settings.js').AlertSettings} settings
   * @param {number} nowMs
   * @returns {{ present: boolean, presentSinceMs: number }}
   */
  tick(tracks, settings, nowMs) {
    if (meetsPersonThreshold(tracks, settings)) {
      this.lastSeenMs = nowMs;
      this.seenSinceMs ??= nowMs;
      if (!this.present && nowMs - this.seenSinceMs >= settings.enterMs) {
        this.present = true;
        this.presentSinceMs = nowMs;
      }
    } else {
      this.seenSinceMs = null;
      if (this.present && nowMs - this.lastSeenMs >= settings.leaveMs) this.present = false;
    }
    return { present: this.present, presentSinceMs: this.presentSinceMs };
  }
}

/**
 * @param {import('../tracker/bytetrack-lite.js').Track} t
 * @param {import('./settings.js').AlertSettings} settings
 */
export function trackCountsAsPerson(t, settings) {
  if (t.missed !== 0) return false;
  if (settings.useConfirmedOnly && !t.confirmed) return false;
  if (t.score < settings.minScore) return false;
  return true;
}

/**
 * @param {import('../tracker/bytetrack-lite.js').Track[]} tracks
 * @param {import('./settings.js').AlertSettings} settings
 */
export function countMatchingPersons(tracks, settings) {
  let n = 0;
  for (const t of tracks) {
    if (trackCountsAsPerson(t, settings)) n += 1;
  }
  return n;
}

/**
 * @param {import('../tracker/bytetrack-lite.js').Track[]} tracks
 * @param {import('./settings.js').AlertSettings} settings
 */
export function meetsPersonThreshold(tracks, settings) {
  return countMatchingPersons(tracks, settings) >= settings.minPersonCount;
}
