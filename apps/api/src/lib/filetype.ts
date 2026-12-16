// 依檔案內容判斷格式（不相信瀏覽器給的類型），並檢查副檔名是否對得上（A.8.7 防範惡意軟體、A.8.26 應用程式安全）
import { UPLOAD_TYPES } from '@zz/shared'

const startsWith = (b: Buffer, sig: number[], at = 0) => sig.every((v, i) => b[at + i] === v)
const ascii = (b: Buffer, from: number, to: number) => b.subarray(from, to).toString('latin1')

/** 回傳判斷出的 MIME（不支援的格式也回傳名稱，好讓錯誤訊息寫清楚） */
export function sniff(b: Buffer, ext: string): string {
  if (startsWith(b, [0xff, 0xd8, 0xff])) return 'image/jpeg'
  if (startsWith(b, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png'
  if (ascii(b, 0, 6) === 'GIF87a' || ascii(b, 0, 6) === 'GIF89a') return 'image/gif'
  if (ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 12) === 'WEBP') return 'image/webp'
  if (ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 12) === 'WAVE') return 'audio/wav'
  if (ascii(b, 0, 2) === 'BM') return 'image/bmp'
  if (ascii(b, 0, 5) === '%PDF-') return 'application/pdf'
  if (startsWith(b, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])) return 'application/msword'
  if (startsWith(b, [0x50, 0x4b, 0x03, 0x04])) {
    // Office、OpenDocument 都是 zip：從檔案內的路徑判斷是哪一種
    const head = ascii(b, 0, Math.min(b.length, 64 * 1024))
    if (head.includes('word/')) return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    if (head.includes('xl/')) return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    if (head.includes('ppt/')) return 'application/vnd.openxmlformats-officedocument.presentationml.presentation'
    if (head.includes('application/vnd.oasis.opendocument.text')) return 'application/vnd.oasis.opendocument.text'
    if (head.includes('application/vnd.oasis.opendocument.spreadsheet')) return 'application/vnd.oasis.opendocument.spreadsheet'
    return 'application/zip'
  }
  if (ascii(b, 0, 6) === 'Rar!\x1a\x07') return 'application/vnd.rar'
  // AAC（ADTS）：同步碼 12 個 1、layer 欄位是 00；MP3 的 layer 不是 00
  if (b[0] === 0xff && (b[1] & 0xf6) === 0xf0) return 'audio/aac'
  if (ascii(b, 0, 3) === 'ID3' || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0)) return 'audio/mpeg'
  if (ascii(b, 4, 8) === 'ftyp') return ascii(b, 8, 12).startsWith('M4A') ? 'audio/mp4' : 'video/mp4'
  if (startsWith(b, [0x1a, 0x45, 0xdf, 0xa3])) return 'video/webm'
  // 文字檔：合法 UTF-8 且沒有 NUL；看起來像 HTML、SVG、腳本的一律不收
  const sample = b.subarray(0, 8192)
  if (!sample.includes(0)) {
    const text = new TextDecoder('utf-8', { fatal: false }).decode(sample)
    if (/<svg|<\?xml/i.test(text)) return 'image/svg+xml'
    if (/<(html|script|iframe|body|!doctype)/i.test(text)) return 'text/html'
    if (!text.includes('�')) return 'text/plain'
  }
  void ext
  return 'application/octet-stream'
}

export type CheckResult = { ok: true; mime: string } | { ok: false; message: string }

export function checkUpload(b: Buffer, filename: string): CheckResult {
  const m = filename.match(/\.([A-Za-z0-9]{1,5})$/)
  if (!m) return { ok: false, message: '檔名沒有副檔名，請確認檔案後再上傳' }
  const ext = m[1].toLowerCase()
  const mime = sniff(b, ext)
  const type = UPLOAD_TYPES.find((t) => t.mime === mime)
  if (!type) return { ok: false, message: `檔案格式不被支援（判斷為 ${mime}）` }
  if (!(type.ext as readonly string[]).includes(ext)) return { ok: false, message: `副檔名與內容不符：內容是 ${mime}，副檔名卻是 .${ext}` }
  return { ok: true, mime }
}

/** 圖片寬高（只讀檔頭） */
export function imageSize(b: Buffer, mime: string): { width: number; height: number } | null {
  try {
    if (mime === 'image/png') return { width: b.readUInt32BE(16), height: b.readUInt32BE(20) }
    if (mime === 'image/gif') return { width: b.readUInt16LE(6), height: b.readUInt16LE(8) }
    if (mime === 'image/webp') {
      const kind = ascii(b, 12, 16)
      if (kind === 'VP8 ') return { width: b.readUInt16LE(26) & 0x3fff, height: b.readUInt16LE(28) & 0x3fff }
      if (kind === 'VP8L') { const n = b.readUInt32LE(21); return { width: (n & 0x3fff) + 1, height: ((n >> 14) & 0x3fff) + 1 } }
      if (kind === 'VP8X') return { width: 1 + b.readUIntLE(24, 3), height: 1 + b.readUIntLE(27, 3) }
    }
    if (mime === 'image/jpeg') {
      let i = 2
      while (i < b.length) {
        if (b[i] !== 0xff) return null
        const marker = b[i + 1]
        const len = b.readUInt16BE(i + 2)
        if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return { height: b.readUInt16BE(i + 5), width: b.readUInt16BE(i + 7) }
        i += 2 + len
      }
    }
  } catch { /* 檔頭不完整 */ }
  return null
}
