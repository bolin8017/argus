/**
 * Covers the browser with a page of notes or a page the user chose, in a window
 * of its own that also hides the tab strip.
 *
 * Chrome lets a hidden page open a window without a click once the user allows
 * pop-ups for this site. It never lets one bring an existing tab or window to
 * the front, so notes that lost the focus are closed and opened again.
 *
 * A page cannot tell whether another program hides its window: Chrome reports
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
    return this._keep(openWindow(url), url);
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
   * Call from a click. The first window uses the click up, so the second one
   * tells whether Chrome allows windows without a click, and stays as a preview.
   * @param {string} [url] as for open()
   * @returns {boolean}
   */
  probe(url = '') {
    this.close();
    const first = openWindow('');
    const allowed = this._keep(openWindow(url), url);
    first?.close();
    return allowed;
  }
}

function openWindow(url) {
  const { availLeft = 0, availTop = 0, availWidth, availHeight } = screen;
  return window.open(url || PAGE, '_blank', `popup,left=${availLeft},top=${availTop},width=${availWidth},height=${availHeight}`);
}
