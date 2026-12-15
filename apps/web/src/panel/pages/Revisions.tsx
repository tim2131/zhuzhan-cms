// 修訂版本：左邊版本時間軸，右邊「畫面比對／文字差異」，可以預覽或還原任何一版
import { useEffect, useMemo, useState } from 'react'
import { Link, useParams } from 'react-router'
import { ArrowLeft, Eye, History, PenLine, RotateCcw } from 'lucide-react'
import { CONTENT_STATUS, type ContentStatus } from '@zz/shared'
import { api } from '../../lib/api'
import { useLoad } from '../../lib/hooks'
import { useSession } from '../../lib/session'
import type { Body, Revision } from '../../lib/types'
import { Button, Empty, fmt, Seg, useUI } from '../../ui/ui'
import RenderFrame from '../../site/RenderFrame'
import { diffHtml } from '../shared/diff'
import { useCrumbs } from '../Layout'

interface List { title: string; kind?: string; type?: string; status?: ContentStatus; isLive?: boolean; items: Revision[]; currentId: number | null; keep: number; canRestore: boolean }
interface Full { id: number; title: string; body: Body; note: string; createdAt: string; author: string }

export default function Revisions({ entity }: { entity: 'content' | 'template' }) {
  const { id } = useParams()
  const ui = useUI()
  const { me } = useSession()
  const base = entity === 'template' ? `/panel/templates/${id}` : location.pathname.replace(/\/revisions$/, '')
  const api0 = entity === 'template' ? `/panel/templates/${id}` : `/panel/contents/${id}`
  const { data, reload } = useLoad(() => api.get<List>(`${api0}/revisions`), [api0])
  const isPage = location.pathname.startsWith('/panel/pages')
  const listLabel = entity === 'template' ? (data?.type === 'header' || data?.type === 'footer' ? '頁首與頁尾' : '模板') : isPage ? '頁面' : '文章'
  const listUrl = entity === 'template' ? (data?.type === 'header' || data?.type === 'footer' ? '/panel/layout' : '/panel/templates') : isPage ? '/panel/pages' : '/panel/posts'
  useCrumbs([{ label: listLabel, to: listUrl }, { label: data?.title ?? '…', to: base }, { label: '修訂版本' }])
  const [sel, setSel] = useState<number | null>(null)
  const [view, setView] = useState<'visual' | 'text'>('visual')
  const [a, setA] = useState<Full | null>(null)
  const [cur, setCur] = useState<Full | null>(null)
  useEffect(() => { if (data && sel === null) setSel(data.items.find((x) => x.id !== data.currentId)?.id ?? data.items[0]?.id ?? null) }, [data, sel])
  useEffect(() => { if (sel) void api.get<Full>(`${api0}/revisions/${sel}`).then(setA) }, [sel, api0])
  useEffect(() => { if (data?.currentId) void api.get<Full>(`${api0}/revisions/${data.currentId}`).then(setCur); else setCur(null) }, [data?.currentId, api0])
  const selItem = data?.items.find((x) => x.id === sel)
  const isCurrent = !!sel && sel === data?.currentId
  const diff = useMemo(() => (a && cur ? diffHtml(a.body.html, cur.body.html) : []), [a, cur])
  const changed = diff.filter((d) => d.kind !== 'eq').length

  const preview = () => {
    if (!a || !me) return
    const key = Math.random().toString(36).slice(2, 10)
    try { localStorage.setItem(`zz:preview:${key}`, JSON.stringify({ at: Date.now(), kind: entity === 'template' ? data?.type : isPage ? 'page' : 'post', title: a.title, body: a.body, site: me.site.code, revision: selItem?.no })); window.open(`/preview/${key}`, '_blank') }
    catch { ui.toast('error', '瀏覽器無法暫存預覽內容') }
  }
  const restore = async () => {
    if (!selItem) return
    const liveNote = entity === 'template' ? (data?.type === 'header' || data?.type === 'footer' ? '全站的頁首頁尾會立即更新。' : '') : data?.isLive ? '這份內容目前是公開的，還原後前台會立即更新（沒有發布權限的帳號會改存成修改稿，送審通過後才更新）。' : '這份內容目前不是公開的，還原後仍是原本的狀態。'
    const ok = await ui.confirm({ title: `還原成第 ${selItem.no} 版？`, body: <>內容會換成 {fmt(selItem.createdAt, true)} 由 {selItem.author} 儲存的版本。目前的內容已經保存在版本清單裡，之後還是可以再換回來。<br /><br />{liveNote}</>, confirm: `還原成第 ${selItem.no} 版`, tone: 'warn', icon: <RotateCcw /> })
    if (!ok) return
    try { const r = await api.post<{ message: string; notices?: string[] }>(`${api0}/revisions/${selItem.id}/restore`); ui.ok(r.message, r.notices); setSel(null); await reload() } catch (e) { ui.fail(e) }
  }

  return (
    <>
      <div className="page-head">
        <div><h1>修訂版本</h1><p className="desc">每次儲存（內容有變動時）都會留下一個版本，最多保留 {data?.keep ?? 20} 個。選一個版本，和目前的內容比較後決定要不要還原。</p></div>
        <div className="actions"><Link className="btn" to={listUrl}><ArrowLeft />返回</Link><Link className="btn" to={base}><PenLine />回到編輯器</Link></div>
      </div>
      <div className="rev-layout">
        <section className="card">
          <div className="card-h"><h2>版本</h2><span className="spacer" />{data?.status && <span className="badge">{CONTENT_STATUS[data.status]}</span>}</div>
          {data && !data.items.length ? <Empty icon={<History />} title="還沒有版本">儲存一次之後就會出現。</Empty> : (
            <ol className="timeline" aria-label="版本清單">
              {data?.items.map((r) => (
                <li key={r.id}><button type="button" aria-current={r.id === sel} onClick={() => setSel(r.id)}>
                  <span className="dot" />
                  <span><span className="t">第 {r.no} 版{r.id === data.currentId && <span className="badge ok" style={{ marginLeft: 6, height: 20 }}>目前版本</span>}</span>
                    <span className="s" style={{ display: 'block' }}><time>{fmt(r.createdAt, true)}</time>・{r.author}</span>
                    {r.note && <span className="s" style={{ display: 'block', color: 'var(--ink-2)' }}>{r.note}</span>}
                  </span>
                </button></li>
              ))}
            </ol>
          )}
        </section>
        <section className="card" style={{ minWidth: 0 }}>
          <div className="card-h" style={{ flexWrap: 'wrap' }}>
            <h2>預覽對照</h2>
            <Seg label="比對方式" value={view} onChange={setView} options={[{ value: 'visual', label: '畫面比對' }, { value: 'text', label: '文字差異' }]} />
            <span className="spacer" />
            <Button size="sm" icon={<Eye />} disabled={!a} onClick={preview}>預覽此版本</Button>
            {data?.canRestore && <Button size="sm" variant="primary" icon={<RotateCcw />} disabled={!selItem || isCurrent} title={isCurrent ? '這就是目前的版本' : undefined} onClick={restore}>還原至此版本</Button>}
          </div>
          {isCurrent && <div className="notice" style={{ margin: 14 }}>這一版就是目前的內容。選左邊其他版本來比較。</div>}
          {!data?.currentId && data && data.items.length > 0 && <div className="notice warn" style={{ margin: 14 }}>目前的內容還沒有對應的版本（可能是在其他地方修改後還沒儲存），比較時以最新的版本為準。</div>}
          {view === 'visual' && a && me && (
            <div className="compare">
              <div><div className="cap">第 {selItem?.no} 版・{a.title}</div><RenderFrame title={`第 ${selItem?.no} 版`} html={a.body.html} css={a.body.css} theme={me.site.theme} site={me.site.code} height={entity === 'template' ? 'auto' : 620} /></div>
              <div><div className="cap">目前版本{cur ? `・${cur.title}` : ''}</div>{cur ? <RenderFrame title="目前版本" html={cur.body.html} css={cur.body.css} theme={me.site.theme} site={me.site.code} height={entity === 'template' ? 'auto' : 620} /> : <Empty icon={<History />} title="沒有可比較的目前版本" />}</div>
            </div>
          )}
          {view === 'text' && a && cur && (
            <div className="diff" aria-label="文字差異">
              {a.title !== cur.title && <p style={{ marginBottom: 12 }}><b>標題：</b><del>{a.title}</del> → <ins>{cur.title}</ins></p>}
              <p className="muted" style={{ marginBottom: 12, fontSize: 13 }}>{changed ? `有 ${changed} 處不同。` : '文字內容相同（可能只改了樣式或排版，請看畫面比對）。'}<span style={{ marginLeft: 8 }}><del>刪除線</del>：第 {selItem?.no} 版有、目前沒有；<ins>綠色</ins>：目前新增的。</span></p>
              {diff.map((d, i) => (
                <div key={i} style={{ padding: '4px 0', borderLeft: d.kind === 'eq' ? '3px solid transparent' : '3px solid var(--warn)', paddingLeft: 10, opacity: d.kind === 'eq' ? .7 : 1 }}>
                  {d.parts.map((p, k) => (p.t === 'add' ? <ins key={k}>{p.v}</ins> : p.t === 'del' ? <del key={k}>{p.v}</del> : <span key={k}>{p.v}</span>))}
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </>
  )
}
