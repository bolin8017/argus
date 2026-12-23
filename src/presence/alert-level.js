/**
 * Alert levels and firing rules for graded presence alerts.
 */

export const ALERT_NONE = 'none';
export const ALERT_PERSON = 'person';
export const ALERT_FACE = 'face';

export const ALERT_LABELS = {
  [ALERT_NONE]: '無人',
  [ALERT_PERSON]: '有人',
  [ALERT_FACE]: '偵測到臉',
};

/** Labels while the user is left out: everything is about other people. */
export const OTHERS_LABELS = {
  [ALERT_NONE]: '沒有其他人',
  [ALERT_PERSON]: '有其他人',
  [ALERT_FACE]: '偵測到別人的臉',
};

const PRIORITY = {
  [ALERT_NONE]: 0,
  [ALERT_PERSON]: 1,
  [ALERT_FACE]: 2,
};

export class AlertLevelState {
  constructor() {
    this.level = ALERT_NONE;
    this.lastFireMs = 0;
  }

  reset() {
    this.level = ALERT_NONE;
    this.lastFireMs = 0;
  }

  /**
   * @param {'none' | 'person' | 'face'} nextLevel
   * @param {{ repeatIntervalSec: number }} settings
   * @param {number} nowMs
   * @returns {{ fire: boolean, level: 'none' | 'person' | 'face' }}
   */
  tick(nextLevel, settings, nowMs) {
    const previous = this.level;
    this.level = nextLevel;

    let fire = false;
    if (nextLevel === ALERT_NONE) {
      this.lastFireMs = 0;
      return { fire, level: this.level };
    }

    const enteredFromNone = previous === ALERT_NONE;
    const upgraded = PRIORITY[nextLevel] > PRIORITY[previous];
    const downgraded = PRIORITY[nextLevel] < PRIORITY[previous];
    if (enteredFromNone || upgraded) {
      fire = true;
      this.lastFireMs = nowMs;
      return { fire, level: this.level };
    }
    if (downgraded) {
      this.lastFireMs = nowMs;
      return { fire, level: this.level };
    }

    const intervalMs = settings.repeatIntervalSec * 1000;
    if (intervalMs > 0 && this.lastFireMs > 0 && nowMs - this.lastFireMs >= intervalMs) {
      fire = true;
      this.lastFireMs = nowMs;
    }

    return { fire, level: this.level };
  }
}

/**
 * Hold back a new person alert while a face may still qualify, so that someone
 * facing the camera sounds one alert instead of two. The wait is limited: the
 * person is reported even if the face never qualifies.
 *
 * @param {'none' | 'person' | 'face'} currentLevel
 * @param {'none' | 'person' | 'face'} actualLevel
 * @param {boolean} facePending
 * @param {number} waitedMs time since the person became present
 * @param {number} maxWaitMs
 */
export function shouldSuppressPersonAlert(currentLevel, actualLevel, facePending, waitedMs, maxWaitMs) {
  return (
    currentLevel === ALERT_NONE &&
    actualLevel === ALERT_PERSON &&
    facePending &&
    waitedMs < maxWaitMs
  );
}
