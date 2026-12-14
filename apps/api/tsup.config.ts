import { defineConfig } from 'tsup'

export default defineConfig({
  entry: ['src/index.ts', 'src/db/setup.ts', 'src/vercel.ts'],
  format: ['esm'],
  target: 'node20',
  platform: 'node',
  clean: true,
  // 每個入口各自完整打包：vercel.ts 第一行載入的預設環境變數才會在 config 之前執行
  splitting: false,
  sourcemap: true,
  // 共用套件是 TS 原始碼，直接打包進來
  noExternal: ['@zz/shared'],
  onSuccess: 'cp -r src/db/migrations dist/',
})
