/**
 * Who showed up while this tab was open. Kept in memory only: times and levels,
 * never pictures.
 */

const RANK = { none: 0, person: 1, face: 2 };

export class SessionLog {
  constructor(limit = 20) {
    this.limit = limit;
    /** @type {{ label: string, level: string, start: number, end: number | null }[]} newest first */
    this.entries = [];
  }

  /**
   * One visit is one entry, which keeps the highest level it reached.
   * @param {'none' | 'person' | 'face'} level
   * @param {string} label
   * @param {number} now epoch milliseconds
   * @returns {boolean} whether the entries changed
   */
  update(level, label, now) {
    const open = this.entries.find((entry) => entry.end === null);
    if (level === 'none') {
      if (!open) return false;
      open.end = now;
      return true;
    }
    if (!open) {
      this._add({ label, level, start: now, end: null });
      return true;
    }
    if (RANK[level] <= RANK[open.level]) return false;
    open.level = level;
    open.label = label;
    return true;
  }

  /** Someone who came and went while the user was away. */
  addAwayVisit(label, { start, end }) {
    this._add({ label, level: 'away', start, end });
  }

  /** @param {string} label @param {number} now */
  addFailure(label, now) {
    this.update('none', '', now);
    this._add({ label, level: 'failed', start: now, end: now });
  }

  _add(entry) {
    this.entries.unshift(entry);
    this.entries.length = Math.min(this.entries.length, this.limit);
  }
}
