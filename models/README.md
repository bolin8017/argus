# models/

Detector weights. The Phase 1 files are not committed to git (see `.gitignore`).

## Quick start

```bash
npm run model:fetch          # downloads yolo11n.onnx (fp32) by default
npm run model:fetch -- --list  # show all supported weights
```

The script verifies SHA-256 and is idempotent — re-running on an existing
verified file is a no-op (use `-- --force` to re-download).

## Supported weights

| Name | File | Size | Notes |
|---|---|---|---|
| `yolo11n` (default) | `yolo11n.onnx` | 10.7 MiB | fp32, COCO80, 1×3×640×640. Works on both WebGPU and WASM EP. |
| `yolo11n-fp16` | `yolo11n_fp16.onnx` | 5.4 MiB | fp16 variant, **WebGPU only** (WASM EP has poor fp16 op coverage). |

Source: <https://huggingface.co/webnn/yolo11n> (Ultralytics YOLO11n exported to
ONNX). License: **AGPL-3.0** — fine for prototyping; revisit before shipping
commercial (we plan to evaluate YOLOX-nano / RT-DETR for Apache-licensed
alternatives, per the project README).

## If you already have a `.pt`

```bash
yolo export model=yolo11n.pt format=onnx opset=17 imgsz=640 half=false
mv yolo11n.onnx models/
```

`half=false` keeps fp32 so the WASM fallback path stays usable. Then verify:

```bash
shasum -a 256 models/yolo11n.onnx
# expect: 7d8fd1717d9d5bbab6986cd134afb620649c7a394303d55b1e09fc00804cc5c1
```

If your re-export doesn't match this hash, that's expected (export is not
bit-reproducible across torch versions). The hash check only applies to the
binary we mirror from Hugging Face.

## Phase 2 (YuNet)

`yunet/face_detection_yunet_2026may.onnx` is committed: 0.2 MB, **MIT** ([`yunet/LICENSE`](yunet/LICENSE)).

- Source: [OpenCV Zoo at 26cc381](https://github.com/opencv/opencv_zoo/tree/26cc381e4d2594bb9f47a26eb8fd96c94a13660d/models/face_detection_yunet)
- SHA-256: `ebafce4e3c118d6554634be5c27ab333b4c047a9a8c3faf1d7cf93101c22f0f0`
- Input: 1×3×H×W, blue-green-red from 0 to 255, H and W in steps of 32. The 2023 files take 640×640 only.

It replaced BlazeFace, which called most people without a visible face a face at the score Argus used. On COCO val2017 people at least 144 px high in a 640×360 frame:

| | Faces found (210 people) | Faces claimed on people without one (98) | Time per person |
|---|---:|---:|---:|
| BlazeFace, score 0.2 | 99.5% | 93.9% | 35 ms |
| YuNet, score 0.75 | 92.4% | 9.2% | 13 ms |

One WASM thread in Chrome. The people without a visible face have no nose or eye points in the COCO labels; some of their boxes do hold somebody else's face.
