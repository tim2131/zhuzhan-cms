import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5174,
    // 開發時把 /api 轉給 Laravel 後端（php artisan serve --port=4200）；要接舊的 Node 版設 API_URL=http://localhost:4100
    proxy: { '/api': { target: process.env.API_URL ?? 'http://127.0.0.1:4200', changeOrigin: true } },
    // Docker 掛載 Windows／macOS 資料夾時收不到檔案變更通知，改用輪詢
    watch: process.env.DOCKER_POLL ? { usePolling: true, interval: 300 } : undefined,
  },
  css: { preprocessorOptions: { scss: { quietDeps: true, silenceDeprecations: ['import', 'global-builtin', 'color-functions', 'mixed-decls', 'if-function'] } } },
  build: {
    chunkSizeWarningLimit: 1400 /* 編輯器（GrapesJS）約 1.3MB，只有進編輯器才載入 */,
    // 正式建置拿掉 console 與 debugger（Vite 8 改用 Oxc 壓縮，舊的 esbuild drop 設定不再生效）；開發模式照常保留
    rolldownOptions: { output: { minify: { compress: { dropConsole: true, dropDebugger: true } } } },
  },
})
