# Comprehensive review, 2026-12-22

Scope: the whole repository at `c3d9a94`, which matches the live site (ignoring line
endings) for `index.html`, `src/app.js` and `src/presence/coordinator.js`.

`[tested]` means the behavior was reproduced, not only read. Browser tests ran the unmodified app
in desktop Chrome with a synthetic webcam showing two people, on a six-core desktop with a
mid-range discrete GPU. Alert-logic tests drove the real tracker, face throttle and state classes
with synthetic boxes. Baseline: 27/27 unit tests pass, `npm run build` and
`npm run verify:pages` succeed.

## Themes

1. **Argus can stop watching without saying so.** A hidden tab, a lost camera, a failing GPU or a
   muted volume slider each end detection while the page still looks healthy or shows a stale
   state. For an alert tool this matters more than speed or accuracy.
2. **Alert timing is counted in frames.** The same preset behaves differently at 2, 15 and 30
   frames per second, up to never alerting at all.
3. **Tests stop short of where it breaks.** The app loop, coordinator, sound channel and loader have
   no tests, the alert-level tests never combine it with a real tracker or frame rate, and CI does
   not run the existing tests.

## Findings

### Detection loop (`src/app.js`, `src/detector/`)

| ID | Sev | Where | Finding |
|----|-----|-------|---------|
| app-1 | H | `src/app.js:162-168` | `[tested]` Detection stops whenever the page is hidden. Foreground 11-14 inferences/s; another tab in front 0/s for 9 s; window minimized 0/s for 6 s. The loop is driven by `requestVideoFrameCallback`, which follows rendering. The header comment says the opposite. |
| app-2 | H | `src/app.js:192-200` | `[tested]` Camera loss or repeated inference errors are invisible. After the track ended: 0 inferences/s, status still green `running`, lamp still `person`. After 5 s of throwing inference: same. Nothing listens for `ended`, and the last tracks keep being fed to the coordinator. |
| app-3 | M | `src/detector/ort-loader.js:101-118` | `[tested]` With an adapter present but device creation failing (injected), the page stopped responding for at least 24 s and never reached WASM. WASM alone works on the same machine (4.4-6.8 fps). Cause of the hang not established. |
| app-4 | M | `src/app.js:80-81` | `[tested]` Every Start builds new pipelines: three starts fetched the 10.2 MiB model three times. Old sessions are never released. |
| app-5 | L | `src/app.js:126-149,202-203` | `[tested]` Stop during an inference lets the finishing frame redraw: boxes stay on the canvas and the HUD shows 2 tracks after `stopped`. |
| app-6 | L | `src/detector/ort-loader.js:25-37` | `[tested]` One failed runtime download is cached as a rejected promise. Pressing Start again fails without a new request until the page is reloaded. |
| app-7 | L | `src/app.js:79-107` | The camera prompt appears only after all models are downloaded. |
| app-8 | L | `src/pipeline/face.js:136-160` | `[tested]` The green face box is drawn away from the face. Human returns wrong coordinates when the crop is not square: in a 363x512 crop the box center came back at x=120 instead of about 166. Padding each crop to a square corrects it. Alerts are unaffected; they use only whether a face exists. |

Columns: ID = finding key; Sev = H user-visible breakage, M silent misbehavior or broken contract,
L edge case or hygiene; Where = file and lines; Finding = behavior and evidence.

Direction for app-1: move capture and inference into a Worker fed by `MediaStreamTrackProcessor`.
A prototype running this repository's own `PersonPipeline` that way kept 24-31 inferences/s with
the tab hidden and 26-31 with the window minimized. Not yet checked: the face stage in a Worker,
and support outside Chromium, where a fallback plus an honest "paused" state is needed.

### Alerts (`src/presence/`)

| ID | Sev | Where | Finding |
|----|-----|-------|---------|
| alert-1 | H | `src/presence/channels/sound.js:48`, `src/app.js:200,207` | `[tested]` With sound on and volume 0, the first alert throws `RangeError` (an exponential ramp cannot target 0). The throw skips `schedule()`, so detection ends for good. |
| alert-2 | M | `src/presence/alert-level.js:71-73`, `src/pipeline/face.js:107` | `[tested]` At 2 fps in the standard preset, a person facing the camera for 40 s triggers no alert. Face samples arrive every 5 frames (2.5 s), too sparse for 2 hits in 2 s, but recent enough to keep suppressing the person alert. 2 fps was simulated; the test machine's WASM path runs at 4.4-6.8 fps. |
| alert-3 | M | `src/presence/alert-level.js:43-54` | `[tested]` The repeat interval is reset whenever the state drops to none. A detection flickering 10 frames on, 5 off at 30 fps fires 120 alerts/min; a steady person fires 6. |
| alert-4 | M | `src/presence/coordinator.js:197-206` | `[tested]` With minimum persons set to 2, the user's own face raises the alert to face level even when the second person faces away. |
| alert-5 | L | `src/presence/coordinator.js:119-123` | `[tested]` In "minimum persons", Backspace then `2` gives 12, because the field is rewritten on every keystroke. Clearing "minimum confidence" saves 0. |
| alert-6 | L | `src/detector/yolo.js:53` | "Minimum confidence" below 0.25 has no effect; the detector already drops those boxes. |
| alert-7 | L | `src/presence/channels/notification.js:43` | System notifications close themselves after 1.2 s. |

Columns: as above.

### Delivery (`public/`, `scripts/`, CI, dependencies)

| ID | Sev | Where | Finding |
|----|-----|-------|---------|
| infra-1 | M | `public/_headers:7` | `[tested]` `no-store` on every file: a first visit to the live site moved 16.5 MiB, a second visit 16.0 MiB, nothing from cache. The model is 10.2 MiB of that. |
| infra-2 | M | `scripts/vendor-ort.mjs:48`, `scripts/verify-vendor.mjs:17-25` | `[tested]` Upgrading ONNX Runtime Web will break deploys. Its asyncify WASM is 22.58 MiB in 1.26.0 (used here), 24.56 in 1.29.0, 25.54 in 1.30.0 and 27.42 in 1.31.1 (latest). Cloudflare Pages rejects files over 25 MiB, and `verify:pages` checks existence only. The JSPI build is 17.09 MiB in 1.31.1 and is the candidate to evaluate. |
| infra-3 | M | `.github/workflows/ci.yml:20-27` | CI never runs `npm test`. `main` is unprotected and `CF_PAGES_ENABLE` is unset, so Cloudflare's own Git integration deploys regardless of CI. |
| infra-4 | L | `.github/dependabot.yml` | Six Dependabot PRs are open, the oldest since 2026-05-15, and the last Dependabot run was 2026-08-10. This matches GitHub's pause for inactive repositories. The labels it asks for do not exist. |
| infra-5 | L | `package-lock.json` | One high-severity `protobufjs` advisory through `onnxruntime-web`. The string does not occur in the shipped bundle. |
| infra-6 | L | live site | Missing files return the home page with status 200, which hides broken asset paths. A `404.html` fixes it. |

Columns: as above.

### Development server and documents

| ID | Sev | Where | Finding |
|----|-----|-------|---------|
| dev-1 | M, security | `server.mjs` | `[tested]` The local development server needs hardening before it is exposed to a network or tunnel. Details follow with the fix. The live site does not run this code. |
| test-1 | M | `tests/` | No automated test covers YOLO decoding, the tracker, the coordinator, sound or the app loop. |
| docs-1 | L | `vendor/README.md:9,17`, `docs/UPGRADING.md:65` | Lists the dropped JSEP files, calls the existing `vendor:ort` script future work, and links to `docs/docs/DEPLOY.md`. |
| docs-2 | L | `index.html:364-371` | The page serves AGPL-3.0 weights without a license notice or a link to the source. |
| code-1 | L | `src/presence/coordinator.js:250`, `src/presence/state.js:73-77` | Unused: `resetToDefaults`, and the `fire` and `edgeEnter` results that `AlertLevelState` replaced. |
| ui-1 | L | `index.html:287`, `src/app.js:213-227` | The HUD is an `aria-live` region rewritten ten times a second, which floods screen readers. |

Columns: as above.

Data safety: no findings; the app stores only settings in `localStorage`. Committed secrets: none
found.

## Open product question

Answered 2026-12-22: the camera faces the user, so batch 4 should leave the user out.

The default minimum is one person. On a laptop whose camera faces the user, the user alone triggers
6 alerts a minute in the standard preset `[tested]`. Raising the minimum to 2 is the current
workaround and leads to alert-4. The lasting fix is for Argus to know which person is the user.

## Roadmap

| Order | Batch | Findings | Depends on |
|-------|-------|----------|------------|
| 1 | Run unit tests and a fake-webcam browser smoke test in CI | infra-3, test-1 | none |
| 2 | Make alerts fire correctly at any frame rate and volume | alert-1, alert-2, alert-3, alert-5, alert-6, alert-7 | 1 |
| 3 | Move detection into a Worker with an explicit health state | app-1 to app-7 | 1 |
| 4 | Ignore the user's own person and face | alert-4, product question | 2, a product decision |
| 5 | Cache large assets, guard the 25 MiB limit, upgrade the runtime | infra-1, infra-2, infra-4, infra-5, infra-6 | 1 |
| 6 | Harden the development server | dev-1 | none |
| 7 | Documents, notices, dead code and display fixes | docs-1, docs-2, code-1, ui-1, app-8 | none |

Columns: Order = suggested sequence; Batch = one concern, one pull request; Findings = IDs above;
Depends on = batches or decisions that must land first.

## Sources

- [Cloudflare Pages limits](https://developers.cloudflare.com/pages/platform/limits/): 25 MiB per file.
- [Dependabot updates stopped](https://docs.github.com/en/code-security/reference/supply-chain-security/troubleshoot-dependabot/dependabot-updates-stopped): pause rule for inactive repositories.
