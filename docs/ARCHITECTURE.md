# Argus Architecture

Argus is a browser-only, two-stage vision app. The production build is a static site: HTML, JavaScript modules, local model files, vendored browser runtimes, and cross-origin isolation headers.

## Pipeline

```text
webcam frame
  -> detection worker (src/worker/)
  -> PersonPipeline
       YOLO11n ONNX
       ONNX Runtime Web
       WebGPU when available, single-threaded WASM fallback
  -> ByteTrack-lite
       IoU matching
       EMA-smoothed boxes
  -> FacePipeline
       Human / BlazeFace
       runs inside person ROIs
       throttles detection per track
  -> back on the page
  -> PresenceCoordinator
       person state
       face freshness window
       alert-level priority
  -> channels
       sound
       Web Notification
       page color
```

Detection runs in a worker because browsers stop a hidden page's video callbacks and animation frames, but not its workers. It looks three times a second (`src/worker/frame-period.js`) to keep an all-day session light: that is enough to notice someone walking up, and the alert timing below does not depend on the rate. Both runtimes use one thread, because more threads finish a frame sooner but burn more CPU in total.

| Browser | How frames reach the worker | Tab hidden or minimized |
|---------|-----------------------------|-------------------------|
| Chrome, Edge | `MediaStreamTrackProcessor` stream | keeps detecting |
| Others | one `ImageBitmap` per video frame | pauses; the tab title says so |

### When detection ends on its own

The page never claims to be watching when nothing is being detected. It stops the session, shows the problem in the headline, the corner window and the tab title, says what to do about it below the headline, and uses every enabled alert channel once when:

- the camera is disconnected,
- no result arrives for 10 seconds, whether from missing frames or failing inference,
- the worker crashes, or the alert code throws.

After a stall or a crash, the next start loads a fresh worker. WebGPU falls back to WASM the same way: each attempt gets its own worker, because a failed WebGPU start leaves ONNX Runtime unusable in the worker it ran in.

The camera picture shows only while the camera settings are open, in a `<video>` of its own, so nothing is decoded or drawn for it otherwise. It is CSS-mirrored. Model input stays unmirrored, and the overlay mirrors its draw calls so bounding boxes match the user's view.

## First Visit

`src/ui/setup.js` writes `data-setup` on `<html>`, and `app.css` shows the parts of the page that belong there:

- `new`: the drawing from `src/ui/desk-plan.js`, with a button for the steps and one to start with the defaults.
- `steps`: one of the `.item` sections at a time. They are the regular settings, so there is no second copy to keep in line. The camera starts in the first step and keeps running through the others.
- `done`: the status, with the settings folded below it. Starting without the steps leads here too.

## Status and Corner Window

`src/ui/status-view.js` owns everything that shows state: headline, corner window, tab title and tab icon. It combines a phase (`idle`, `starting`, `watching`, `failed`) with the alert level, and writes three attributes on `<html>`:

- `data-phase` and `data-level` are always true.
- `data-tone` picks the colors. With the color channel off it stays at the phase, so the dot, corner window, tab title and tab icon keep calm while the words still tell the truth.

Amber means people. Red is left out, because Chrome puts a red icon on every tab that uses the camera.

`src/ui/corner-window.js` shows the same state in a Document Picture-in-Picture window while the user looks at something else. While a session runs, the page registers a Media Session handler for `enterpictureinpicture`, and Chrome calls it when the user leaves a tab that is using the camera ([automatic picture-in-picture](https://developer.chrome.com/blog/automatic-picture-in-picture)). Chrome closes the window when the user returns.

- This works on `https://` and `file://` only. On `http://localhost`, open the window with the button, or use a Pages preview.
- The user has to allow it once. Chrome asks in the first window that opens.
- The window stays open when detection ends on its own, so that it can say so. Stopping closes it.
- Chrome sets the smallest size, 240 by 52 CSS pixels plus its own title bar, and picks the corner.

The button in the window follows the state. `知道了` keeps the rest of a visit calm: no repeats and no color until the visitor leaves.

### Covering the browser

With the `cover` channel on, `src/presence/channels/cover.js` opens the user's `coverUrl`, or `/notes/` when that is empty, in a new tab, once per visit. The tab comes to the front, together with its window when the user is in another Chrome window, and closing it leads back to the tab they were on (measured in Chrome 159).

- A hidden page may open a tab without a click only after the user allows pop-ups for the site. It can never bring an existing tab to the front, so notes that lost the focus are closed and opened again.
- A page cannot tell whether another program hides the browser: Chrome reports the notes as focused either way. The first alert therefore always goes out, and only the repeats are dropped.
- While the notes are up, the corner window shows the color but no words about the visitor, who may be reading along.
- `Cross-Origin-Opener-Policy: same-origin` cuts the tie to a page of another site. Argus then cannot see whether it is still open, nor close it, so every visit opens a new tab and the user closes it. `same-origin-allow-popups` would keep the tie, but would also let that page navigate the Argus tab.
- The notes stay until the user closes them. The visitor may only have stepped out of the camera's view.

People are marked by box only. The face box is drawn on `tests/face.html`, not in the app, where the label says whether a face is visible.

## Alert Model

The alert coordinator emits one highest-priority state per tick:

| Level | UI label | Meaning |
|-------|----------|---------|
| 0 | `無人` | No person meets the configured threshold. |
| 1 | `有人` | A qualifying person is present. |
| 2 | `偵測到臉` | A fresh face sample qualifies inside a person track. |

With `ignoreSelf` on (the default), the largest qualifying box is taken to be the user before any level is computed: it does not count toward the minimum number of people, and its face does not raise the level. The labels become `只有你`, `背後有人` and `有人面向螢幕`. When a visitor's box is larger than the user's, the two swap roles; the alert still sounds, but the face level then depends on the user's face. Settings saved before this option existed counted the user, so a saved minimum above one is lowered by one on load.

`src/presence/away.js` looks for visits to an empty desk, from time and box size alone: the desk is empty for a minute, someone about as close as the user stays for at least three seconds, and the desk is empty again. Whoever stays five minutes is taken to be the user, back at work. These visits go into the log and the corner window, and raise no alert.

Face alerts use fresh detector samples, not cached boxes, so throttled face detection does not keep a stale face state alive forever.

All alert timing is in milliseconds, never in frames, so a preset behaves the same at 2 and at 30 frames per second:

| Preset | Seen before present | Unseen before gone | Face window / hits | Repeat |
|--------|--------------------:|-------------------:|-------------------:|-------:|
| `安靜` | 500 ms | 3000 ms | 3000 ms / 2 | 30 s |
| `標準` | 200 ms | 2000 ms | 2000 ms / 2 | 10 s |
| `敏感` | 0 ms | 1000 ms | 1500 ms / 1 | 5 s |

Two rules keep one visit from sounding many alerts. The face level needs the listed hits to start but lasts until its window holds none. A person alert waits for a pending face for at most one face window, then sounds anyway.

## Runtime Assets

Argus avoids CDN runtime dependencies in production.

| Asset | Location | Source |
|-------|----------|--------|
| YOLO11n ONNX weights | `models/` | Downloaded by `npm run model:fetch` |
| ONNX Runtime Web bundle | `vendor/ort/` | Copied from `onnxruntime-web` |
| Human ESM bundle | `vendor/human/` | Copied from `@vladmandic/human` |
| BlazeFace model | `models/human/` | Copied from `@vladmandic/human` |
| TFJS WASM backend | `vendor/human/tfjs-wasm/` | Copied from TensorFlow.js dependencies |

`postinstall` runs `vendor:ort` and `vendor:human`, so `npm install` or `npm ci` recreates the vendored runtime tree.

## Repository Layout

```text
argus/
  index.html              # Main UI
  notes/                  # The page that covers the browser
  server.mjs              # Local static server with isolation headers
  public/_headers         # Cloudflare Pages COOP/COEP/CORP headers
  wrangler.toml           # Pages output directory and project name
  src/
    app.js                # Camera, session state, presence tick, log and statistics
    worker/               # Detection worker and its page-side engine
    detector/             # ORT loader and YOLO post-processing
    tracker/              # ByteTrack-lite implementation
    pipeline/             # Person and face pipelines
    presence/             # Alert settings, state, coordinator, channels
    ui/                   # First visit, status view, corner window, messages, overlay and styles
  scripts/
    fetch-model.mjs       # Download and verify YOLO weights
    vendor-ort.mjs        # Stage ONNX Runtime Web files
    vendor-human.mjs      # Stage Human, BlazeFace, and TFJS WASM files
    verify-vendor.mjs     # Verify required runtime/model files
    build-pages.mjs       # Assemble dist/ for Pages
  tests/
    *.test.js             # Node unit tests: alerts, tracker, YOLO decoding
    browser/              # Full app in Chrome with a fake webcam
    fixtures/             # Fake webcam clip
    yolo.html             # Manual YOLO smoke page
    face.html             # Manual person-to-face smoke page
  models/                 # Large model files, gitignored
  vendor/                 # Vendored runtime files, gitignored
```

## Scripts

| Script | Purpose |
|--------|---------|
| `npm run dev` | Start the local server on port 8765. |
| `npm test` | Run Node unit tests. |
| `npm run test:browser` | Run the app in Chrome with a fake webcam. |
| `npm run model:fetch` | Download and verify the default YOLO ONNX model. |
| `npm run vendor:ort` | Copy ONNX Runtime Web files into `vendor/ort/`. |
| `npm run vendor:human` | Copy Human, BlazeFace, and TFJS WASM files. |
| `npm run verify:vendor` | Verify local `models/` and `vendor/` assets. |
| `npm run build` | Fetch model assets and assemble `dist/`. |
| `npm run verify:pages` | Verify the production-shaped `dist/` bundle. |

## CI and Deploy

`.github/workflows/ci.yml` runs on pushes and pull requests to `main` or `master`.

The verify job runs:

```bash
npm ci
npm test
npm run build
npm run verify:pages
npm run test:browser
```

When `CF_PAGES_ENABLE` is true on a `main` push, the workflow uploads `dist/` and deploys it to Cloudflare Pages. See [`DEPLOY.md`](DEPLOY.md) for setup.

## Browser Notes

- WebGPU-capable Chromium browsers should use the WebGPU path for person detection.
- Safari and Firefox fall back to WASM where supported.
- Threaded WASM requires cross-origin isolation, so `server.mjs` and `public/_headers` both set COOP/COEP/CORP headers.
- Only Chrome is tested. Mobile Safari may suspend the camera of a hidden tab altogether.

## Third-Party Licenses

| Component | License | Notes |
|-----------|---------|-------|
| Argus source code | MIT | See [`LICENSE`](../LICENSE). |
| Default YOLO11n ONNX weights | AGPL-3.0 | See [`models/README.md`](../models/README.md). |
| `@vladmandic/human` | MIT | BlazeFace assets are staged from the npm package. |
| `onnxruntime-web` | MIT | Browser runtime files are vendored locally. |
| TensorFlow.js WASM backend | Apache-2.0 | Vendored alongside Human. |
