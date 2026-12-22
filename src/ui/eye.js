/**
 * The Argus eye, drawn as a peacock feather's eyespot: barbs, bronze, teal, and
 * a blue pupil. Closed, it is a lid with the lower barbs as lashes. In the page, CSS moves it through custom properties (app.css):
 * `--open` 0 to 1, `--pupil` as a scale, `--gaze-x` and `--gaze-y` from -1 to 1.
 */

const PUPIL = 'M100 76c12-5 29 3 29 23 0 18-14 29-29 29s-29-11-29-29c0-20 17-28 29-23z';

export const EYE_SVG = `
<svg class="eye" viewBox="0 0 200 200" aria-hidden="true" focusable="false">
  <circle class="eye-barbs" cx="100" cy="100" r="88" />
  <g class="eye-open">
    <ellipse class="eye-bronze" cx="100" cy="100" rx="74" ry="70" />
    <ellipse class="eye-gold" cx="100" cy="100" rx="61" ry="57" />
    <ellipse class="eye-teal" cx="100" cy="100" rx="55" ry="51" />
    <path class="eye-pupil" d="${PUPIL}" />
  </g>
  <path class="eye-lid" d="M24 100a76 38 0 0 0 152 0" />
</svg>`;

/** Tab icon colors by state: the disc is the page's ground color, so tab and page agree. */
const ICON = {
  idle: { disc: '#8fa8a0', open: false },
  none: { disc: '#0c4a4e', open: true },
  person: { disc: '#e9a23b', open: true },
  face: { disc: '#b72e17', open: true },
  failed: { disc: '#55595c', open: false },
};

/** @param {keyof typeof ICON} state */
export function faviconUrl(state) {
  const { disc, open } = ICON[state];
  const inside = open
    ? '<ellipse cx="16" cy="16" rx="11" ry="10" fill="#fff"/><circle cx="16" cy="16" r="6.5" fill="#17216b"/>'
    : '<path d="M6 16h20" stroke="#fff" stroke-width="4" stroke-linecap="round"/>';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><circle cx="16" cy="16" r="16" fill="${disc}"/>${inside}</svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}
