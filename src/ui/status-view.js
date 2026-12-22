/**
 * The page as one status light. Shows what Argus is doing (phase) and who is
 * there (level) through the ground color, the headline, the eye, the tab title
 * and the tab icon.
 *
 * The headline always tells the truth. Turning the color channel off only keeps
 * the ground color, tab title and tab icon calm.
 */

import { EYE_SVG, faviconUrl } from './eye.js';
import { formatClock, formatDuration } from './messages.js';

export const IDLE_HEADLINE = '有人走到你背後\u200b就提醒你';
export const STARTING_HEADLINE = '正在開始';

export class StatusView {
  /** @param {Document} doc */
  constructor(doc = document) {
    this.doc = doc;
    this.root = doc.documentElement;
    this.headline = doc.getElementById('headline');
    this.detail = doc.getElementById('detail');
    this.icon = doc.getElementById('favicon');
    this.themeColor = doc.getElementById('theme-color');
    this.idleTitle = doc.title;
    this.idleDetail = this.detail.textContent;
    for (const el of doc.querySelectorAll('[data-eye]')) el.innerHTML = EYE_SVG;

    /** @type {'idle' | 'starting' | 'watching' | 'failed'} */ this.phase = 'idle';
    this.phaseSince = 0;
    this.phaseDetail = '';
    this.problemHeadline = '';
    this.level = 'none';
    this.levelSince = 0;
    this.label = '';
    this.colored = true;
    this.trying = false;
    this.paused = false;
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
   * @param {{ colored?: boolean, trying?: boolean }} [opts] `trying` marks a rehearsal without a visitor
   */
  setState(level, label, { colored = true, trying = false } = {}) {
    if (
      level === this.level &&
      label === this.label &&
      colored === this.colored &&
      trying === this.trying
    ) {
      return;
    }
    // Going from a person to their face is still the same visit.
    if ((level === 'none') !== (this.level === 'none')) this.levelSince = Date.now();
    this.level = level;
    this.label = label;
    this.colored = colored;
    this.trying = trying;
    this.render();
  }

  /** Whether a hidden tab has stopped detection, which only its title can show. */
  setPaused(paused) {
    this.paused = paused;
    this.render();
  }

  /** Point the eye at a spot in the mirrored preview, each axis from -1 to 1. */
  setGaze(x, y) {
    this.root.style.setProperty('--gaze-x', x.toFixed(2));
    this.root.style.setProperty('--gaze-y', y.toFixed(2));
  }

  render() {
    const someone = this.level === 'person' || this.level === 'face';
    const shownLevel = someone && this.colored ? this.level : 'none';
    this.root.dataset.phase = this.phase;
    this.root.dataset.level = this.level;
    this.root.dataset.ground = shownLevel === 'none' ? this.phase : shownLevel;
    setText(this.headline, this._headline(someone));
    this.renderDetail();

    const title = this._title(shownLevel);
    if (this.doc.title !== title) this.doc.title = title;
    const icon = { idle: 'idle', starting: 'idle', watching: 'none', failed: 'failed' }[this.phase];
    this.icon.href = faviconUrl(shownLevel === 'none' ? icon : shownLevel);
    this.themeColor.content = this.doc.defaultView.getComputedStyle(this.root).getPropertyValue('--ground').trim();
  }

  /** The line under the headline. Call every second or so: it counts time. */
  renderDetail() {
    setText(this.detail, this._detail());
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
      return `${formatClock(this.levelSince)} 出現，已經 ${formatDuration(Date.now() - this.levelSince)}。`;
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
