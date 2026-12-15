# Figma 作品集版產生工具（築站 ZHUZHAN CMS）

從網站實際畫面產生 Figma 作品集檔：前台（主站台、四個子站台）與後台（最高管理者）× 裝置（桌機 1440、平板 834、手機 390）逐頁擷取，轉成可編輯圖層（文字、色塊、圖示），字型照網站實際使用的字型家族，並接上原型連線。

1. 啟動網站（Laravel API ＋ `apps/web` 的 Vite，網址預設 http://127.0.0.1:5173）
2. 擷取：`node tools/figma-portfolio/grab.js`（可加 `ROLES=guest DEVS=d` 或頁面 id 只擷取部分），輸出到 `out/`
   - 預覽框（iframe）裡的內容一併轉成圖層；外部內容（Google 地圖）連不到，用線上網站截圖放在 `ext/`，缺的會列在 `ext/need.json`
3. `node audit.js`（圖層擋住文字）、`node textfit.js`（文字溢出外框）
4. 產生外掛程式：`OUT=code-x.js node build.js build guest|admin`，最後 `node build.js links` 接原型連線與流程起點
5. Figma：在檔名含「築站」的檔案執行外掛（其他檔案不會被改到），畫面分成「桌機／平板／手機」三頁

`out/`、`ext/`、`code*.js` 是產出檔，不進版控。
