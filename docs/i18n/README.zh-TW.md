# Argus

**把 webcam 變成瀏覽器內的後方來人提醒。**

希臘神話裡永不闔眼的百眼巨人；在你看不到的地方，替你看著。

[![CI](https://github.com/bolin8017/argus/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/bolin8017/argus/actions/workflows/ci.yml)

[English](../../README.md) · [線上 Demo](https://argus-bnl.pages.dev/) · [架構](../ARCHITECTURE.md) · [部署](../DEPLOY.md) · [貢獻](../../CONTRIBUTING.md)

Argus 是一個 browser-only 的即時視覺作品：它在本機瀏覽器裡偵測人、追蹤畫面中的人形，並在臉部進入畫面時提高提醒等級。整個應用可以部署成靜態網站，不需要後端推論服務、桌面程式、Python 環境或 GPU driver 設定。

## 它做什麼

第一次打開時，頁面會用一張座位圖說明 Argus 在做什麼，再用三步完成設定：看著鏡頭畫面確認拍得到背後的走道、選擇提醒方式、決定有人來時要不要切換分頁。設定完，同樣的選項會收在狀態下面，隨時可以改。

Argus 會讀取 webcam 畫面，並回報三個清楚、不誇大的狀態：

- `無人`：目前沒有符合門檻的人。
- `有人`：畫面中偵測到人。
- `偵測到臉`：在人物區域內偵測到臉，提醒等級提高。

鏡頭通常朝著使用者，所以預設會把最靠近鏡頭的人當成使用者，不列入計算，狀態文字改成 `只有你`、`背後有人`、`有人面向螢幕`。Argus 不辨識也不儲存身分，因此使用者離開座位時，單獨走近的人會被當成使用者。鏡頭對著門口之類的地方時，請關掉這個選項。

去看別的網頁時，螢幕角落會出現一個小視窗，一直顯示在最上層：只有你的時候是灰色，有人來就轉成琥珀色，回到 Argus 分頁就自動關閉。這是 Chrome 內建的自動子母畫面，不用安裝擴充功能或程式，第一次使用時瀏覽器會先問你要不要允許。不會自動開啟小視窗的瀏覽器，可以用頁面上的按鈕打開；完全不支援的，請改用系統通知。

同事過來找你說話時，按小視窗上的 `知道了`，Argus 就會安靜到對方離開。

Argus 也能在有人來時切到另一個分頁：自動開啟你指定的網頁或一頁筆記，關掉就回到原本看的那一頁。這個功能預設關閉，要先在 Chrome 允許這個網站開啟彈出式視窗，而且遮不住瀏覽器以外的程式。

開完會回來，也能知道有沒有人來過你的座位：座位空了 1 分鐘以上，中間有人來過又離開，小視窗就會告訴你，紀錄裡也有時間和停留多久。Argus 不認得臉，你自己短暫回座也會算進去。

也可以設定打開網頁就自動開始；把 Argus 設成瀏覽器開啟時的網頁，每天就不用再按。

提醒方式有提示音、系統通知和變色，變色的是角落小視窗、分頁標題和分頁圖示。沒有別人在場也能先試一次提醒。出現紀錄會列出有人來的時間和停留多久，只留在記憶體裡，不存影像。靈敏度可以直接選「安靜」、「標準」或「敏感」，也能在「細部調整」裡修改判定門檻。

## 亮點

- **瀏覽器內 ML：** 不把影像送到伺服器，不需要桌面 agent，也不用安裝 Python、Docker 或 GPU driver。
- **兩階段視覺管線：** 先用 YOLO11n 找人，再只在人物 ROI 內跑 BlazeFace，降低不必要的臉部推論。
- **可展示的工程完整度：** real-time video loop、tracking smoothing、alert state machine、unit tests、CI、Cloudflare Pages deployment 都有實作。
- **靜態網站部署：** production 版本只有 HTML、JavaScript、vendored browser runtimes、model assets 和必要的 isolation headers。

## 立即試用

開啟網站並允許攝影機權限：

**https://argus-bnl.pages.dev/**

建議使用 Chromium 系瀏覽器取得最佳體驗。分頁要保持開啟；為了省電，Argus 每秒只看三次畫面。Chrome 和 Edge 切到其他分頁或最小化後仍會繼續偵測，其他瀏覽器會暫停，並在分頁標題顯示「已暫停」。沒有 WebGPU 時，Safari 和 Firefox 會改用 WASM。

## 架構概覽

```text
webcam frame
  -> person detector：YOLO11n + ONNX Runtime Web
  -> track smoothing：ByteTrack-lite
  -> face detector：Human / BlazeFace inside person ROIs
  -> graded alert coordinator
  -> sound / notification / corner window
```

預覽畫面會鏡像顯示給使用者，但模型讀取的是原始畫面；overlay 會補償鏡像座標，讓偵測框對齊你看到的位置。

完整 pipeline、repo layout、CI、asset handling 和 runtime notes 請看 [`ARCHITECTURE.md`](../ARCHITECTURE.md)。

## 本機執行

```bash
git clone https://github.com/bolin8017/argus.git
cd argus
nvm use                    # optional: Node 24 per .nvmrc
npm install                # vendors browser runtimes
npm run model:fetch        # downloads YOLO weights
npm run dev                # http://localhost:8765/
```

打開 `http://localhost:8765/` 並允許攝影機權限。

## 開發與驗證

```bash
npm test
npm run build
npm run verify:pages
npm run test:browser       # 需要 Chrome，使用假攝影機
```

手動檢查頁：

- [`/tests/yolo.html`](../../tests/yolo.html)：拖放圖片後測試 YOLO preprocess、inference 和 NMS。
- [`/tests/face.html`](../../tests/face.html)：用拖放圖片測試主應用相同的人形到臉部管線。

## 文件

- [`ARCHITECTURE.md`](../ARCHITECTURE.md)：pipeline、repo layout、scripts、CI 和 runtime assets。
- [`DEPLOY.md`](../DEPLOY.md)：Cloudflare Pages 和 tunnel demo。
- [`UPGRADING.md`](../UPGRADING.md)：dependency、model 和 vendored asset 更新。
- [`models/README.md`](../../models/README.md)：模型下載、weights 和授權說明。

## 授權與安全

此 repo 的 source code 採 MIT License。預設 YOLO11n ONNX weights 是 AGPL-3.0；若要重新散布或做成產品，請先閱讀 [`models/README.md`](../../models/README.md)。

Argus 是個人與教育用途的 demo，不是安全關鍵監控系統。
