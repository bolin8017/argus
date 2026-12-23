/**
 * The small always-on-top window that shows the status while the user looks at
 * other pages, so that Argus needs neither an extension nor an installed app.
 *
 * Chrome opens it without a click when the user leaves a page that is using the
 * camera, and closes it when they return. That works on https:// and file://
 * only, never on http://localhost.
 * https://developer.chrome.com/blog/automatic-picture-in-picture
 *
 * open() needs a click, and covers browsers without the automatic part.
 */

/** The smallest window Chrome allows. */
const SIZE = { width: 240, height: 52 };

export class CornerWindow {
  constructor() {
    this.supported = 'documentPictureInPicture' in globalThis;
    /** @type {Window | null} */ this._window = null;
    this._tone = 'idle';
    this._text = '';
  }

  /**
   * Come along whenever the user leaves this page.
   * @returns {boolean} whether the browser knows how to do that
   */
  follow() {
    return this.supported && this._setHandler(() => void this.open());
  }

  /** Stop coming along. An open window stays, because it may have to report a problem. */
  unfollow() {
    if (this.supported) this._setHandler(null);
  }

  async open() {
    if (this._window) return;
    try {
      const win = await documentPictureInPicture.requestWindow(SIZE);
      this._window = win;
      win.addEventListener('pagehide', () => {
        this._window = null;
      });
      const doc = win.document;
      doc.documentElement.lang = document.documentElement.lang;
      doc.title = 'Argus';
      const css = doc.createElement('link');
      css.rel = 'stylesheet';
      css.href = new URL('/src/ui/corner.css', location.href).href;
      const status = doc.createElement('p');
      status.setAttribute('role', 'status');
      doc.head.append(css);
      doc.body.append(status);
      this._render();
    } catch (err) {
      console.warn('[corner-window] did not open:', err);
    }
  }

  close() {
    this._window?.close();
  }

  /** @param {string} tone see TONES in status-view.js @param {string} text */
  show(tone, text) {
    if (tone === this._tone && text === this._text) return;
    this._tone = tone;
    this._text = text;
    this._render();
  }

  _render() {
    if (!this._window) return;
    const { body } = this._window.document;
    body.dataset.tone = this._tone;
    body.querySelector('p').textContent = this._text;
  }

  _setHandler(handler) {
    try {
      navigator.mediaSession.setActionHandler('enterpictureinpicture', handler);
      return true;
    } catch {
      return false; // the browser does not know this action
    }
  }
}
