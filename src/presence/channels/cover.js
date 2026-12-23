/**
 * Covers the browser with a page of notes, in a window of its own that also
 * hides the tab strip.
 *
 * Chrome lets a hidden page open a window without a click once the user allows
 * pop-ups for this site. It never lets one bring an existing tab or window to
 * the front, so notes that lost the focus are closed and opened again.
 *
 * A page cannot tell whether another program hides its window: Chrome reports
 * the notes as focused even then. So covering never replaces an alert.
 */

const PAGE = '/notes/';

export class CoverChannel {
  constructor() {
    /** @type {Window | null} */ this._window = null;
  }

  get isOpen() {
    return this._window !== null && !this._window.closed;
  }

  /** @returns {boolean} false when Chrome blocks pop-ups here */
  open() {
    if (this.isOpen && this._window.document.hasFocus()) return true;
    this.close();
    this._window = openWindow();
    return this._window !== null;
  }

  close() {
    if (this.isOpen) this._window.close();
    this._window = null;
  }

  /**
   * Call from a click. The first window uses the click up, so the second one
   * tells whether Chrome allows windows without a click, and stays as a preview.
   * @returns {boolean}
   */
  probe() {
    this.close();
    const first = openWindow();
    this._window = openWindow();
    first?.close();
    return this._window !== null;
  }
}

function openWindow() {
  const { availLeft = 0, availTop = 0, availWidth, availHeight } = screen;
  return window.open(PAGE, '_blank', `popup,left=${availLeft},top=${availTop},width=${availWidth},height=${availHeight}`);
}
