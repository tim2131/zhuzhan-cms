// 前後端共用的表單驗證（前端即時提示、後端最終把關，訊息一致）
import { z } from 'zod'

export const bodySchema = z.object({
  html: z.string().max(500_000, '內容太長（最多 50 萬字元）'),
  css: z.string().max(100_000, '樣式最多 100000 個字').default(''),
})
export type ContentBody = z.infer<typeof bodySchema>

const id = z.number().int().positive()
const optDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, '日期格式不正確').nullable().optional()
const text = (max: number, label: string) => z.string({ error: `${label}格式不正確` }).trim().max(max, `${label}最多 ${max} 個字`)

export const seoSchema = z.object({
  title: text(70, 'SEO 標題').default(''),
  description: text(160, 'SEO 描述').default(''),
  noindex: z.boolean().default(false),
}).partial()

export const contentSaveSchema = z.object({
  title: text(200, '標題').min(1, '請輸入標題'),
  slug: text(120, '代稱').optional(),
  body: bodySchema.optional(),
  excerpt: text(500, '摘要').optional(),
  url: z.string().trim().max(500).regex(/^https?:\/\/\S+$/i, '外部連結必須是完整的 http 或 https 網址').optional(),
  categoryId: id.nullable().optional(),
  tagIds: z.array(id).max(30, '標籤最多 30 個').optional(),
  featuredMediaId: id.nullable().optional(),
  seo: seoSchema.optional(),
  options: z.object({ hideTitle: z.boolean(), hideAuthor: z.boolean(), hideDate: z.boolean(), motion: z.string().max(20) }).partial().optional(),
  showFrom: optDate,
  showTo: optDate,
  visibility: z.enum(['publish', 'draft', 'private', 'password']).optional(),
  password: z.string().max(60).optional(),
  publishedAt: z.string().datetime({ offset: true, error: '發布時間格式不正確' }).nullable().optional(),
  note: text(120, '版本說明').optional(),
  /** 開啟編輯器時的更新時間，用來偵測別人同時修改 */
  baseUpdatedAt: z.string().nullable().optional(),
  force: z.boolean().optional(),
}).refine((v) => !v.showFrom || !v.showTo || v.showFrom <= v.showTo, { message: '下架日期不能早於上架日期', path: ['showTo'] })
  .refine((v) => v.visibility !== 'password' || v.password === undefined || v.password.length >= 4, { message: '密碼至少 4 個字元', path: ['password'] })
export type ContentSave = z.infer<typeof contentSaveSchema>

export const contentCreateSchema = z.object({
  kind: z.enum(['page', 'post', 'link']),
  title: text(200, '標題').min(1, '請輸入標題'),
  templateId: id.nullable().optional(),
  url: z.string().trim().max(500).regex(/^https?:\/\/\S+$/i, '外部連結必須是完整的 http 或 https 網址').optional(),
  categoryId: id.nullable().optional(),
})

export const BULK_ACTIONS = { trash: '移至回收桶', restore: '還原', delete: '永久刪除', publish: '發布', draft: '改為草稿' } as const
export const bulkSchema = z.object({ ids: z.array(id).min(1, '請先勾選項目').max(200), action: z.enum(['trash', 'restore', 'delete', 'publish', 'draft']) })

export const termSchema = z.object({
  name: text(60, '名稱').min(1, '請輸入名稱'),
  slug: text(80, '代稱').optional(),
  description: text(200, '內容說明').optional(),
})

/** 內容狀態（列表、篩選、標籤顏色共用） */
export const CONTENT_STATUS = {
  publish: '已發布', scheduled: '排程發布', expired: '已下架', draft: '草稿', private: '私密', password: '受密碼保護',
  pending: '待審核', rejected: '已退回', trash: '回收桶',
} as const
export type ContentStatus = keyof typeof CONTENT_STATUS

/** 可上傳的檔案格式（媒體新增頁的表格、前後端檢查共用）；BMP、SVG 不收 */
export const UPLOAD_TYPES = [
  { group: '圖片', mime: 'image/jpeg', ext: ['jpg', 'jpeg'] },
  { group: '圖片', mime: 'image/png', ext: ['png'] },
  { group: '圖片', mime: 'image/gif', ext: ['gif'] },
  { group: '圖片', mime: 'image/webp', ext: ['webp'] },
  { group: '文件', mime: 'application/pdf', ext: ['pdf'] },
  { group: '文件', mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', ext: ['docx'] },
  { group: '文件', mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', ext: ['xlsx'] },
  { group: '文件', mime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', ext: ['pptx'] },
  { group: '文件', mime: 'application/vnd.oasis.opendocument.text', ext: ['odt'] },
  { group: '文件', mime: 'application/vnd.oasis.opendocument.spreadsheet', ext: ['ods'] },
  { group: '文件', mime: 'application/msword', ext: ['doc', 'xls', 'ppt'] },
  { group: '文字', mime: 'text/plain', ext: ['txt', 'csv', 'vtt'] },
  { group: '壓縮檔', mime: 'application/vnd.rar', ext: ['rar'] },
  { group: '壓縮檔', mime: 'application/zip', ext: ['zip'] },
  { group: '音訊', mime: 'audio/mpeg', ext: ['mp3'] },
  { group: '音訊', mime: 'audio/wav', ext: ['wav'] },
  { group: '音訊', mime: 'audio/mp4', ext: ['m4a'] },
  { group: '音訊', mime: 'audio/aac', ext: ['aac'] },
  { group: '影片', mime: 'video/mp4', ext: ['mp4'] },
  { group: '影片', mime: 'video/webm', ext: ['webm'] },
] as const
/** 示範環境單檔上限（雲端函式的請求大小限制約 4.5 MB） */
export const UPLOAD_MAX_BYTES = 4 * 1024 * 1024
/** 前台圖片依螢幕寬度載入的縮小版寬度（WebP）；原圖比這個窄就直接用原圖 */
export const IMAGE_WIDTHS = [640, 1280, 1920] as const
export const mediaNameSchema = z.string().trim().min(1, '請輸入檔名').max(160).refine((v) => !/[\\/]/.test(v), '檔名不能包含斜線（下載時斜線代表資料夾）')
