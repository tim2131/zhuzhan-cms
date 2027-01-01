# 築站 ZHUZHAN CMS

什麼網站都能自己蓋的網站管理平台：拖拉編輯頁面、文章送審、修訂版本與預覽、多站台、權限總覽、全站樣式與設計片段。

**多站台怎麼切換**：後台左上角（手機在畫面上方）點站台名稱，列出所有站台，換過去會留在同一個功能；Ctrl＋K 也能打站台名稱。登入後看網站，最上面有工具列可以換站台、回後台、編輯這一頁。每個分頁各自記住自己的站台（請求標頭 `X-Site`），同時開兩個分頁管兩個站台不會互相影響；網址加 `?site=站台代號` 可以直接進到某個站台。
這是作品集示範網站，**機構、人物與聯絡方式皆為虛構**（示範內容是一間虛構的「港町美術館」與它的 4 個子網站）。

## 示範帳號

每位訪客進站會拿到一份獨立的示範資料（沙盒），30 天後會自動換一份新的，可以放心操作。密碼都是 `Demo-Pass-2026!`，登入頁可以直接點選帳號。

| 帳號 | 角色 | 可以做的事 |
| --- | --- | --- |
| super（陳淑芬） | 最高管理者 | 全部功能：多站台、元件管理、權限總覽、帳號安全設定 |
| editor（林冠宇） | 一般管理者 | 頁面、文章、媒體、頁首頁尾、導覽列、橫幅、審核文章 |
| writer（黃詩涵） | 投稿者 | 撰寫文章並送審，只看得到儀表板、個人專區與文章 |

## 示範網站

| 網站 | 網址 | 風格（全部是在後台調得到的設定） |
| --- | --- | --- |
| 港町美術館 | `/` | 雜誌編排：區塊編號、細線、方角卡片、展籤式圖說 |
| 港町表演廳 | `/t/hall/` | 演出海報：深色、超大字、斜紋警示條、票根卡片 |
| 港町選物 | `/t/shop/` | 手作溫度：紙張紋理、波浪分隔、拱窗形圖片、價格吊牌 |
| 港町數位典藏 | `/t/archive/` | 科技產品：點陣格線、漸層光暈、Bento 方格、等寬數字 |
| Harbor Museum of Art | `/t/en/` | 英文版（和主站同一套品牌） |

## 技術

- **前端**：React 19、React Router 8、Vite 8、TypeScript 7、GrapesJS 0.23（拖拉編輯器）
- **後端**：Laravel 13（PHP 8.3）、FrankenPHP；資料庫 MySQL 8／MariaDB／TiDB
- **共用**：`packages/shared` 是前後端共用的權限表、預設設定、元件 HTML、設計片段（TypeScript），匯出成 JSON 給 Laravel 讀，兩邊永遠一致
- **資安**（對照 ISO 27001:2022，見 `SPEC.md`）：
  - JWT httpOnly Cookie（只接受 HS256）、每次請求回資料庫確認帳號狀態、閒置登出
  - CSRF 雙重提交＋來源網域檢查、依 IP 限流（IPv6 以 /56 計算）、登入失敗鎖定、兩步驟驗證
  - 編輯器內容伺服器端白名單淨化（HTML5 標準解析器）、上傳依內容判斷格式、所有資料以沙盒與站台隔離
  - 嚴格的回應標頭（CSP、HSTS、nosniff）、操作記錄只能新增、IP 遮罩

## 專案結構

```
apps/server     Laravel 13 API（正式版後端）
apps/web        React 前台＋後台
packages/shared 前後端共用的規則與元件（TypeScript）
apps/api        Node.js 版 API：產生示範資料快照、跑測試（和 Laravel 版行為完全相同）
```

## 本機開發

需要 PHP 8.3+、Composer、Node.js 22+、MySQL 8（或 MariaDB）。

```bash
npm install
cd apps/server && composer setup        # 安裝套件、建立 .env、產生金鑰、建立資料表
php artisan serve --port=4200           # API
cd ../.. && npm run dev -w @zz/web      # 網站 http://localhost:5173（/api 轉給 :4200）
```

## 測試

```bash
cd apps/server && php artisan test      # 單元測試：淨化、上傳格式、權限、密碼規則、IP 判斷

# 端到端＋資安測試（53 項）：對 Laravel 伺服器跑（Node 版也跑同一組，確保兩邊一致）
# AI 助手用模擬供應商；OWNER_PASSWORD 是站長模式測試用的
APP_ENV=testing DB_DATABASE=zhuzhan_lv_test AI_MOCK=1 AI_MAX_CONCURRENT=1 OWNER_PASSWORD=Owner-Test-Pass-2026x php -S 127.0.0.1:4201 -t apps/server/public &
cd apps/api && API_BASE=http://127.0.0.1:4201 OWNER_TEST_PASSWORD=Owner-Test-Pass-2026x TEST_DATABASE_URL=mysql://zz:zz-local@127.0.0.1:3306/zhuzhan_lv_test npx vitest run
```

示範資料改了（`apps/api/src/services/seed.ts`、`packages/shared`）之後，重新匯出給 Laravel：

```bash
cd apps/api && npx tsx --env-file=../../.env scripts-export.ts
```

## Docker

```bash
# 開發環境：改程式存檔就更新，不用在電腦上裝 PHP、Composer、Node.js、MySQL
docker compose -f docker-compose.dev.yml up --build      # 網站與後台 http://localhost:5174，API http://localhost:4200
docker compose -f docker-compose.dev.yml run --rm test   # 單元測試

# 正式版映像本機試跑
docker compose up --build                                # http://localhost:4210（前台、後台、API 同一個容器）
```

每次推上 GitHub，`.github/workflows/docker.yml` 會用 Docker 把兩種環境從頭建一次並檢查。

## 部署（全部免費方案）

| 服務 | 用途 |
| --- | --- |
| Vercel | 前台與後台（靜態檔，不會休眠）；`/api` 由 `middleware.js` 轉送到 Render |
| Render | Laravel API（Docker，`render.yaml`）；免費方案閒置 15 分鐘會休眠 |
| TiDB Cloud Starter | MySQL 相容資料庫 |
| GitHub Actions | 台灣時間 8:00–20:00 每 14 分鐘喚醒 API（`.github/workflows/keep-warm.yml`），每月約 372 小時，在 Render 750 小時的免費額度內 |

1. TiDB：建立 Starter 叢集與資料庫 `zhuzhan`。
2. Render：New → Blueprint 選這個 repo，填入 `DB_HOST`、`DB_USERNAME`、`DB_PASSWORD`、`CORS_ORIGINS`（Vercel 網址）、`EDGE_SECRET` 由 Render 自動產生。資料表在第一次啟動時自動建立。
3. Vercel：匯入 repo（Framework 選 Other），環境變數 `API_ORIGIN`（Render 網址）、`EDGE_SECRET`（和 Render 相同）。
4. AI 助手（選用）：在 Render 填 `AI_GEMINI_KEY`（Google AI Studio 免費金鑰），也可以加 `AI_GROQ_KEY`、`AI_OPENROUTER_KEY`；模型清單自動向供應商查詢。之後到後台「網站設定」開啟「在編輯器開啟 AI 助手」。本機測試可設 `AI_MOCK=1` 用模擬供應商（正式環境不會生效）。
5. GitHub：Settings → Secrets and variables → Actions → Variables 新增 `API_URL`（Render 網址）。

休眠中第一次開啟時，網站會顯示「正在喚醒示範伺服器」與進度，讀取類的請求會自動重試，不會出現錯誤頁。
