/**
 * Everything that shows state: the headline, the corner window, the tab title
 * and the tab icon. They combine what Argus is doing (phase) with who is there
 * (level).
 *
 * The words always tell the truth. Turning the color channel off only keeps the
 * colors and the tab title calm.
 */

import { CornerWindow } from './corner-window.js';
import { formatClock, formatDuration } from './messages.js';

const IDLE_HEADLINE = '有人走到你背後就提醒你';
const STARTING_HEADLINE = '正在開始';

/**
 * Colors by state, also in app.css and corner.css. Amber means people. Red stays
 * out of it: Chrome marks every tab that uses the camera with a red icon.
 */
const TONES = { idle: '#9aa3a8', watching: '#7d868c', person: '#d98a00', face: '#ffb02e', failed: '#3c4043' };

function faviconUrl(tone) {
  const bar = tone === 'failed' ? '<path d="M9 16h14" stroke="#fff" stroke-width="4" stroke-linecap="round"/>' : '';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><circle cx="16" cy="16" r="13" fill="${TONES[tone]}"/>${bar}</svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

export class StatusView {
  /** @param {Document} doc */
  constructor(doc = document) {
    this.doc = doc;
    this.root = doc.documentElement;
    this.headline = doc.getElementById('headline');
    this.detail = doc.getElementById('detail');
    this.icon = doc.getElementById('favicon');
    this.corner = new CornerWindow();
    this.idleTitle = doc.title;
    this.idleDetail = this.detail.textContent;

    /** @type {'idle' | 'starting' | 'watching' | 'failed'} */ this.phase = 'idle';
    this.phaseSince = 0;
    this.phaseDetail = '';
    this.problemHeadline = '';
    this.level = 'none';
    this.levelSince = 0;
    this.label = '';
    this.colored = true;
    this.trying = false;
    this.hush = '';
    this.coverOpen = false;
    this.paused = false;
    /** News for the corner window while nobody is there. */ this.notice = '';
    /** The user has seen the visitor. */ this.onAcknowledge = () => {};
    /** The user wants their own screen back. */ this.onUncover = () => {};
    this.render();
  }

  /**
   * @param {'idle' | 'starting' | 'watching' | 'failed'} phase
   * @param {{ detail?: string, headline?: string }} [text] the headline is for `failed` only
   */
  setPhase(phase, { detail = '', headline = '' } = {}) {
    if (phase !== this.phase) this.phaseSince = Date.now();
    this.phase = phase;
    this.phaseDetail = detail;
    this.problemHeadline = headline;
    this.render();
  }

  /**
   * The visual alert channel.
   * @param {'none' | 'person' | 'face' | 'failed'} level
   * @param {string} label
   * @param {{ colored?: boolean, trying?: boolean, hush?: '' | 'quiet' | 'covered', coverOpen?: boolean }} [opts]
   *   `trying` marks a rehearsal without a visitor. `hush` means the user has acknowledged the
   *   visitor (`quiet`), or that notes cover the browser (`covered`).
   */
  setState(level, label, { colored = true, trying = false, hush = '', coverOpen = false } = {}) {
    if (
      level === this.level &&
      label === this.label &&
      colored === this.colored &&
      trying === this.trying &&
      hush === this.hush &&
      coverOpen === this.coverOpen
    ) {
      return;
    }
    // Going from a person to their face is still the same visit.
    if ((level === 'none') !== (this.level === 'none')) this.levelSince = Date.now();
    this.level = level;
    this.label = label;
    this.colored = colored;
    this.trying = trying;
    this.hush = hush;
    this.coverOpen = coverOpen;
    this.render();
  }

  /** @param {string} text empty to take it away */
  setNotice(text) {
    this.notice = text;
    this.render();
  }

  /** Whether a hidden tab has stopped detection, which only its title and the corner window can show. */
  setPaused(paused) {
    this.paused = paused;
    this.render();
  }

  render() {
    const someone = this.level === 'person' || this.level === 'face';
    const shownLevel = someone && this.colored && this.hush !== 'quiet' ? this.level : 'none';
    const tone = shownLevel === 'none' ? this.phase : shownLevel;
    this.root.dataset.phase = this.phase;
    this.root.dataset.level = this.level;
    this.root.dataset.tone = tone;
    const headline = this._headline(someone);
    setText(this.headline, headline);
    this.renderDetail();
    this.corner.show(tone, this._cornerText(someone, headline), this._cornerAction(someone));

    const title = this._title(shownLevel);
    if (this.doc.title !== title) this.doc.title = title;
    this.icon.href = faviconUrl(tone === 'starting' ? 'idle' : tone);
  }

  /** The line under the headline. Call every second or so: it counts time. */
  renderDetail() {
    setText(this.detail, this._detail());
  }

  _cornerText(someone, headline) {
    if (this.paused) return '已暫停';
    if (!someone) return this._showsNotice() ? this.notice : headline;
    if (!this.hush) return headline;
    // The visitor can read this window too, so with the notes up only its color speaks.
    return this.hush === 'covered' ? 'Argus' : '這次先不提醒';
  }

  _cornerAction(someone) {
    if (someone) return this.hush || this.trying ? null : { label: '知道了', run: () => this.onAcknowledge() };
    if (this.coverOpen) return { label: '收起筆記', run: () => this.onUncover() };
    return this._showsNotice() ? { label: '好', run: () => this.setNotice('') } : null;
  }

  _showsNotice() {
    return this.notice !== '' && this.phase === 'watching' && !this.coverOpen;
  }

  _headline(someone) {
    if (someone) return this.label;
    if (this.phase === 'idle') return IDLE_HEADLINE;
    if (this.phase === 'starting') return STARTING_HEADLINE;
    return this.phase === 'failed' ? this.problemHeadline : this.label;
  }

  _detail() {
    if (this.trying) return '這只是試一次，沒有人真的出現。';
    if (this.phase === 'idle') return this.idleDetail;
    if (this.phase !== 'watching') return this.phaseDetail;
    if (this.level !== 'none') {
      const since = `${formatClock(this.levelSince)} 出現，已經 ${formatDuration(Date.now() - this.levelSince)}。`;
      return this.hush === 'quiet' ? `${since}這次先不提醒，人離開後恢復。` : since;
    }
    return `看守中，已經 ${formatDuration(Date.now() - this.phaseSince)}。${this.phaseDetail}`;
  }

  _title(shownLevel) {
    if (this.paused) return '已暫停 - Argus';
    if (shownLevel !== 'none') return `${this.label} - Argus`;
    if (this.phase === 'failed') return `${this.problemHeadline} - Argus`;
    return this.phase === 'watching' ? '看守中 - Argus' : this.idleTitle;
  }
}

/** Leave equal text alone, so screen readers only hear real changes. */
function setText(el, text) {
  if (el.textContent !== text) el.textContent = text;
}
