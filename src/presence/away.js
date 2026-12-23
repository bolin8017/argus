/**
 * Notices who was at the desk while the user was away.
 *
 * Nobody is recognized, so this is a guess from time and size alone: the desk
 * was empty for a while, then someone was there, then it was empty again. The
 * user dropping by for a moment looks the same.
 */

/** An empty desk for this long means the user has left. */
const AWAY_MS = 60_000;
/** A visit is over when the desk has been empty again for this long. */
const GONE_MS = 5000;
/** Shorter visits are people walking past. */
const STAY_MS = 3000;
/** Whoever stays longer is the user, back at work. */
const RETURN_MS = 5 * 60_000;
/** People further away than the desk look smaller than this share of the user. */
const NEAR_SHARE = 1 / 3;

export class AwayWatch {
  constructor() {
    this.reset();
  }

  reset() {
    this.away = false;
    /** How large the user usually looks. */ this._userArea = 0;
    /** @type {number | null} */ this._lastSeen = null;
    /** @type {number | null} */ this._visitStart = null;
  }

  /**
   * @param {number} area of the nearest person's box, 0 when nobody is there
   * @param {number} now epoch milliseconds
   * @returns {{ start: number, end: number } | null} a visit that is over
   */
  tick(area, now) {
    this._lastSeen ??= now;
    if (area > 0 && area >= this._userArea * NEAR_SHARE) {
      this._lastSeen = now;
      if (!this.away) this._userArea += (area - this._userArea) * (this._userArea ? 0.05 : 1);
      else {
        this._visitStart ??= now;
        if (now - this._visitStart >= RETURN_MS) {
          this.away = false;
          this._visitStart = null;
        }
      }
      return null;
    }

    const empty = now - this._lastSeen;
    if (empty >= AWAY_MS) this.away = true;
    if (this._visitStart === null || empty < GONE_MS) return null;
    const visit = { start: this._visitStart, end: this._lastSeen };
    this._visitStart = null;
    return visit.end - visit.start >= STAY_MS ? visit : null;
  }
}
