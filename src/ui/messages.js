/** What went wrong and what the user can do about it, by cause. */
const PROBLEMS = {
  'camera-denied': {
    headline: '沒有攝影機權限',
    help: '點網址列左邊的圖示，把攝影機改成允許，再按「重新開始」。',
  },
  'camera-missing': {
    headline: '找不到攝影機',
    help: '接上攝影機，再按「重新開始」。',
  },
  'camera-busy': {
    headline: '攝影機被佔用',
    help: '可能有其他程式正在用攝影機。關掉視訊會議之類的程式，再按「重新開始」。',
  },
  'camera-error': {
    headline: '打不開攝影機',
    help: '檢查攝影機的接線和系統的隱私權設定，再按「重新開始」。',
  },
  'camera-disconnected': {
    headline: '偵測中斷',
    help: '攝影機斷線了。重新接上，再按「重新開始」。',
  },
  'no-frames': {
    headline: '偵測中斷',
    help: '攝影機超過 10 秒沒有送出畫面。檢查接線，或看看是不是被其他程式佔用，再按「重新開始」。',
  },
  models: {
    headline: '模型載入失敗',
    help: '檢查網路連線，再按「重新開始」。',
  },
  inference: {
    headline: '偵測中斷',
    help: '偵測模型一直出錯。按「重新開始」，如果還是一樣，請重新整理頁面。',
  },
  crash: {
    headline: '偵測中斷',
    help: '偵測程式意外結束。按「重新開始」，如果還是一樣，請重新整理頁面。',
  },
};

/** @typedef {keyof typeof PROBLEMS} ProblemCause */

export const problemFor = (/** @type {ProblemCause} */ cause) => PROBLEMS[cause];

/** Every headline above, for the display font check. */
export const PROBLEM_HEADLINES = Object.values(PROBLEMS).map((p) => p.headline);

/** @param {unknown} err what getUserMedia() threw @returns {ProblemCause} */
export function cameraProblem(err) {
  switch (/** @type {{ name?: string }} */ (err)?.name) {
    case 'NotAllowedError':
    case 'SecurityError':
      return 'camera-denied';
    case 'NotFoundError':
      return 'camera-missing';
    case 'NotReadableError':
    case 'AbortError':
      return 'camera-busy';
    default:
      return 'camera-error';
  }
}

/** @param {number} ms */
export function formatDuration(ms) {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  if (seconds < 60) return `${seconds} 秒`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} 分鐘`;
  const rest = minutes % 60;
  return `${Math.floor(minutes / 60)} 小時${rest ? ` ${rest} 分鐘` : ''}`;
}

/** @param {number} time epoch milliseconds */
export function formatClock(time) {
  const d = new Date(time);
  return [d.getHours(), d.getMinutes()].map((n) => String(n).padStart(2, '0')).join(':');
}
