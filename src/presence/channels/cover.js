/**
 * Covers what the user was looking at with a new tab: a page they chose, or a
 * page of notes. Closing it leads back to where they were.
 *
 * Chrome lets a hidden page open a tab without a click once the user allows
 * pop-ups for this site. It never lets one bring an existing tab to the front,
 * so notes that lost the focus are closed and opened again.
 *
 * A page cannot tell whether another program hides the browser: Chrome reports
 * the notes as focused even then. So covering never replaces an alert.
 *
 * Our Cross-Origin-Opener-Policy cuts the tie to a page of another site: we can
 * open it, but neither see whether it is still open nor close it.
 */

const PAGE = '/notes/';

export class CoverChannel {
  constructor() {
    /** The notes, while we hold them. @type {Window | null} */ this._window = null;
  }

  /** Whether the notes are open. */
  get isOpen() {
    return this._window !== null && !this._window.closed;
  }

  /** Whether the user has closed the notes. */
  get wasClosed() {
    return this._window !== null && this._window.closed;
  }

  /**
   * @param {string} [url] a page of another site; the notes when empty
   * @returns {boolean} false when Chrome blocks pop-ups here
   */
  open(url = '') {
    if (!url && this.isOpen && this._window.document.hasFocus()) return true;
    this.close();
    return this._keep(openTab(url), url);
  }

  _keep(opened, url) {
    this._window = url ? null : opened;
    return opened !== null;
  }

  close() {
    if (this.isOpen) this._window.close();
    this._window = null;
  }

  /**
   * Call from a click. The first tab uses the click up, so the second one
   * tells whether Chrome allows tabs without a click, and stays as a preview.
   * @param {string} [url] as for open()
   * @returns {boolean}
   */
  probe(url = '') {
    this.close();
    const first = openTab('');
    const allowed = this._keep(openTab(url), url);
    first?.close();
    return allowed;
  }
}

function openTab(url) {
  return window.open(url || PAGE, '_blank');
}
