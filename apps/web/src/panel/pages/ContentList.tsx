// 頁面／文章列表：狀態頁籤、搜尋、分類、只看我的、排序（記一小時）、批次操作、回收桶
import { useEffect, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { ArrowDownUp, Copy, ExternalLink, Eye, FilePlus2, FileText, History, Home, Link2, MoreHorizontal, Newspaper, PenLine, RotateCcw, Search, Trash2, Undo2 } from 'lucide-react'
import { CONTENT_STATUS, type ContentStatus } from '@zz/shared'
import { api } from '../../lib/api'
import { useDebounced, useErrors, useLoad, useRemembered } from '../../lib/hooks'
import { useSession } from '../../lib/session'
import type { ListItem, Term } from '../../lib/types'
import { ago, Button, DialogHead, Empty, Field, FormErrors, invalid, Menu, Modal, Pager, SkeletonRows, StatusBadge, useUI } from '../../ui/ui'
import { useCrumbs } from '../Layout'

type Kind = 'page' | 'post'
const TABS: (ContentStatus | 'all')[] = ['all', 'publish', 'scheduled', 'draft', 'pending', 'rejected', 'private', 'password', 'expired', 'trash']

export default function ContentList({ kind }: { kind: Kind }) {
  const L = kind === 'page' ? '頁面' : '文章'
  useCrumbs([{ label: L }])
  const { can, me } = useSession()
  const ui = useUI()
  const nav = useNavigate()
  const [sp, setSp] = useSearchParams()
  const status = sp.get('status') ?? 'all'
  const [q, setQ] = useState('')
  const dq = useDebounced(q)
  const [page, setPage] = useState(1)
  const [category, setCategory] = useState(sp.get('category') ?? '')
  const tag = sp.get('tag') ?? ''
  const [mine, setMine] = useState(false)
  const [sort, setSort] = useRemembered(`sort:${kind}`, 'date:desc')
  const [sel, setSel] = useState<number[]>([])
  const [creating, setCreating] = useState<null | 'post' | 'page' | 'link'>(null)
  // 網址帶 ?new=1（儀表板、站台清單的「寫文章」）：打開新增視窗，並把參數拿掉，重新整理才不會又跳出來
  useEffect(() => { if (sp.get('new')) { setCreating(kind); setSp({}, { replace: true }) } }, [sp, kind, setSp])
  const [sortKey, dir] = sort.split(':')
  useEffect(() => { setPage(1); setSel([]) }, [status, dq, category, mine, sort, kind])
  const { data, loading, reload } = useLoad(() => api.get<{ items: ListItem[]; total: number; page: number; per: number; counts: Record<string, number>; mineOnly: boolean }>('/panel/contents', { kind, status, q: dq, page, category, tag, mine: mine ? 1 : undefined, sort: sortKey, dir }), [kind, status, dq, page, category, tag, mine, sort])
  const cats = useLoad(() => (kind === 'post' ? api.get<{ items: Term[] }>('/panel/terms', { taxonomy: 'post_category' }) : Promise.resolve({ items: [] as Term[] })), [kind])
  const inTrash = status === 'trash'
  const items = data?.items ?? []
  const allSel = items.length > 0 && items.every((i) => sel.includes(i.id))
  const editUrl = (i: ListItem) => `/panel/${kind === 'page' ? 'pages' : 'posts'}/${i.id}`

  const bulk = async (action: 'trash' | 'restore' | 'delete' | 'publish' | 'draft', ids = sel) => {
    if (action === 'delete' && !(await ui.confirm({ title: `永久刪除 ${ids.length} 筆${L}？`, body: '永久刪除後無法復原，修訂版本也會一併刪除。', confirm: '永久刪除', tone: 'danger' }))) return
    if (action === 'trash' && !(await ui.confirm({ title: `把 ${ids.length} 筆${L}移至回收桶？`, body: `回收桶的內容 30 天內可以還原，超過會自動永久刪除。前台會立即看不到。`, confirm: '移至回收桶', tone: 'warn' }))) return
    try {
      const r = await api.post<{ message: string; notices: string[]; skipped: { title: string; reason: string }[] }>('/panel/contents/bulk', { kind, ids, action })
      ui.ok(r.message, [...r.notices, ...(r.skipped.length > 1 || (r.skipped.length === 1 && ids.length > 1) ? r.skipped.map((s) => `「${s.title}」：${s.reason}`) : [])])
      setSel([]); await reload()
    } catch (e) { ui.fail(e) }
  }
  const duplicate = async (i: ListItem) => { try { const r = await api.post<{ id: number; message: string }>(`/panel/contents/${i.id}/duplicate`); ui.ok(r.message); await reload() } catch (e) { ui.fail(e) } }
  const emptyTrash = async () => {
    if (!(await ui.confirm({ title: '清空回收桶？', body: `回收桶裡的 ${data?.counts.trash ?? 0} 筆${L}會永久刪除，無法復原。`, confirm: '清空回收桶', tone: 'danger' }))) return
    try { const r = await api.post<{ message: string }>('/panel/contents/empty-trash', { kind }); ui.ok(r.message); await reload() } catch (e) { ui.fail(e) }
  }
  const tabs = TABS.filter((t) => t === 'all' || (data?.counts[t] ?? 0) > 0 || t === status || t === 'draft' || t === 'publish' || (t === 'trash' && can(kind === 'page' ? 'page.trash' : 'post.trash')))

  return (
    <>
      <div className="page-head">
        <div>
          <h1>{L}</h1>
          <p className="desc">{kind === 'page' ? '網站的固定頁面，例如關於我們、聯絡資訊。用拖拉的方式排版，發布前可以先預覽。' : data?.mineOnly && !can('content.others') ? '你建立的文章。送審通過後才會出現在網站上。' : '最新消息、活動公告等會依時間排列的內容。'}</p>
        </div>
        <div className="actions">
          {kind === 'post' && can('post.publish') && <Button icon={<Link2 />} onClick={() => setCreating('link')}>新增外部連結</Button>}
          {can(kind === 'page' ? 'page.edit' : 'post.edit') && <Button variant="primary" icon={kind === 'page' ? <FilePlus2 /> : <PenLine />} onClick={() => setCreating(kind)}>{kind === 'page' ? '新增頁面' : '寫文章'}</Button>}
        </div>
      </div>
      <div className="card">
        <div className="tabs" role="tablist" style={{ padding: '0 10px' }}>
          {tabs.map((t) => (
            <button key={t} role="tab" className="tab" aria-selected={status === t} onClick={() => setSp(t === 'all' ? {} : { status: t })}>
              {t === 'all' ? '全部' : CONTENT_STATUS[t]}<span className="n">{t === 'all' ? data?.counts.all ?? '' : data?.counts[t] ?? 0}</span>
            </button>
          ))}
        </div>
        <div className="toolbar">
          <div className="search"><Search /><label className="sr-only" htmlFor="cl-q">搜尋{L}</label><input id="cl-q" className="input input-sm" placeholder={`搜尋${L}標題${kind === 'page' ? '或代稱' : ''}`} value={q} onChange={(e) => setQ(e.target.value)} /></div>
          {kind === 'post' && (
            <><label className="sr-only" htmlFor="cl-cat">分類</label><select id="cl-cat" className="select input-sm" style={{ width: 'auto' }} value={category} onChange={(e) => setCategory(e.target.value)}>
              <option value="">所有分類</option>{cats.data?.items.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select></>
          )}
          {can('content.others') && <label className="check" style={{ fontSize: 13 }}><input type="checkbox" checked={mine} onChange={(e) => setMine(e.target.checked)} />只看我的</label>}
          <span className="spacer" />
          <ArrowDownUp size={15} className="faint desktop-only" aria-hidden />
          <label className="sr-only" htmlFor="cl-sort">排序</label>
          <select id="cl-sort" className="select input-sm" style={{ width: 'auto' }} value={sort} onChange={(e) => setSort(e.target.value)}>
            <option value="date:desc">日期：新到舊</option><option value="date:asc">日期：舊到新</option><option value="updated:desc">最近修改</option><option value="title:asc">標題</option>{kind === 'post' && <option value="views:desc">瀏覽次數</option>}
          </select>
          {inTrash && (data?.counts.trash ?? 0) > 0 && can(kind === 'page' ? 'page.delete' : 'post.delete') && <Button size="sm" variant="danger" icon={<Trash2 />} onClick={emptyTrash}>清空回收桶</Button>}
        </div>
        {inTrash && <div className="notice" style={{ margin: 14, marginBottom: 0 }}><RotateCcw />回收桶裡的{L}前台看不到，30 天內可以還原，超過會自動永久刪除。</div>}
        <div className="table-wrap">
          <table className="table as-list">
            <thead><tr>
              <th className="col-check"><input type="checkbox" aria-label="全選這一頁" checked={allSel} onChange={(e) => setSel(e.target.checked ? items.map((i) => i.id) : [])} /></th>
              <th className="cell-main">標題</th><th className="cell-sub">狀態</th>{kind === 'post' && <th className="hide-sm">分類</th>}<th className="hide-sm">作者</th><th className="hide-sm">{inTrash ? '刪除時間' : '更新'}</th>{kind === 'post' && !inTrash && <th className="hide-sm" style={{ textAlign: 'right' }}>瀏覽</th>}<th className="col-actions"><span className="sr-only">操作</span></th>
            </tr></thead>
            <tbody>
              {loading && !data ? <SkeletonRows cols={kind === 'post' ? 8 : 6} /> : items.map((i) => (
                <tr key={i.id} className={sel.includes(i.id) ? 'is-selected' : ''}>
                  <td className="col-check"><input type="checkbox" aria-label={`選取「${i.title}」`} checked={sel.includes(i.id)} onChange={(e) => setSel(e.target.checked ? [...sel, i.id] : sel.filter((x) => x !== i.id))} /></td>
                  <td className="title-td cell-main">
                    <div className="title-cell row" style={{ gap: 6 }}>
                      {i.isHome && <Home size={14} aria-label="網站首頁" style={{ color: 'var(--brand)', flex: 'none' }} />}
                      {i.kind === 'link' && <Link2 size={14} aria-label="外部連結" className="faint" style={{ flex: 'none' }} />}
                      {inTrash ? <span className="truncate">{i.title}</span> : <Link to={editUrl(i)} className="truncate">{i.title}</Link>}
                    </div>
                    <div className="sub truncate">
                      {i.isHome ? '網站首頁' : i.kind === 'link' ? i.url : i.url}
                      {i.hasPending && <span className="badge warn no-dot" style={{ marginLeft: 6, height: 18 }}>有修改稿</span>}
                    </div>
                    {i.status === 'rejected' && i.rejectReason && <div className="sub" style={{ color: 'var(--danger)' }}>退回原因：{i.rejectReason}</div>}
                  </td>
                  <td className="cell-sub"><StatusBadge status={i.status} /></td>
                  {kind === 'post' && <td className="muted hide-sm">{i.category?.name ?? '—'}</td>}
                  <td className="muted hide-sm" style={{ whiteSpace: 'nowrap' }}>{i.author.name || '—'}</td>
                  <td className="muted num hide-sm" style={{ whiteSpace: 'nowrap' }} title={i.updatedAt ?? ''}>{ago(inTrash ? i.deletedAt : i.updatedAt)}</td>
                  {kind === 'post' && !inTrash && <td className="muted num hide-sm" style={{ textAlign: 'right' }}>{i.views.toLocaleString('zh-TW')}</td>}
                  <td className="col-actions">
                    <div className="row-actions">
                      {inTrash ? (<>
                        <Button size="sm" variant="ghost" icon={<Undo2 />} onClick={() => bulk('restore', [i.id])}>還原</Button>
                        {can(kind === 'page' ? 'page.delete' : 'post.delete') && <Button size="sm" variant="ghost" icon={<Trash2 />} aria-label="永久刪除" onClick={() => bulk('delete', [i.id])} />}
                      </>) : (<>
                        <Link className="btn btn-ghost btn-sm" to={editUrl(i)}><PenLine /><span>編輯</span></Link>
                        {(i.status === 'publish' || i.status === 'password') && <a className="btn btn-ghost btn-sm btn-icon" href={i.url} target="_blank" rel="noopener" aria-label="在網站上檢視"><ExternalLink /></a>}
                        <Menu trigger={(p) => <button type="button" className="btn btn-ghost btn-sm btn-icon" aria-label={`「${i.title}」的更多操作`} {...p}><MoreHorizontal /></button>}>
                          {(close) => (<>
                            {i.kind !== 'link' && <Link className="menu-item" role="menuitem" to={`${editUrl(i)}/revisions`} onClick={close}><History />修訂版本</Link>}
                            {i.kind !== 'link' && <button className="menu-item" role="menuitem" onClick={() => { close(); window.open(`${editUrl(i)}?preview=1`, '_blank') }}><Eye />預覽</button>}
                            {i.kind !== 'link' && can(kind === 'page' ? 'page.edit' : 'post.edit') && <button className="menu-item" role="menuitem" onClick={() => { close(); void duplicate(i) }}><Copy />複製一份</button>}
                            {can(kind === 'page' ? 'page.trash' : 'post.trash') && (<><div className="menu-sep" /><button className="menu-item danger" role="menuitem" onClick={() => { close(); void bulk('trash', [i.id]) }}><Trash2 />移至回收桶</button></>)}
                          </>)}
                        </Menu>
                      </>)}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {data && !items.length && (
            <Empty icon={inTrash ? <Trash2 /> : kind === 'page' ? <FileText /> : <Newspaper />} title={dq ? `找不到「${dq}」` : inTrash ? '回收桶是空的' : `這裡還沒有${L}`}
              action={!dq && !inTrash && can(kind === 'page' ? 'page.edit' : 'post.edit') ? <Button variant="primary" onClick={() => setCreating(kind)}>{kind === 'page' ? '新增頁面' : '寫文章'}</Button> : undefined}>
              {dq ? '換個關鍵字試試，或切換上方的狀態頁籤。' : undefined}
            </Empty>
          )}
        </div>
        {data && <Pager page={data.page} per={data.per} total={data.total} onPage={setPage} />}
      </div>
      <div className={`bulkbar${sel.length ? ' is-open' : ''}`} role="region" aria-label="批次操作">
        <span className="count">已選 {sel.length} 筆</span>
        {inTrash ? (<>
          <Button size="sm" icon={<Undo2 />} onClick={() => bulk('restore')}>還原</Button>
          {can(kind === 'page' ? 'page.delete' : 'post.delete') && <Button size="sm" className="danger" icon={<Trash2 />} onClick={() => bulk('delete')}>永久刪除</Button>}
        </>) : (<>
          {can(kind === 'page' ? 'page.publish' : 'post.publish') && <Button size="sm" onClick={() => bulk('publish')}>發布</Button>}
          {can(kind === 'page' ? 'page.publish' : 'post.publish') && <Button size="sm" onClick={() => bulk('draft')}>改為草稿</Button>}
          {can(kind === 'page' ? 'page.trash' : 'post.trash') && <Button size="sm" className="danger" icon={<Trash2 />} onClick={() => bulk('trash')}>移至回收桶</Button>}
        </>)}
        <Button size="sm" onClick={() => setSel([])}>取消選取</Button>
      </div>
      {creating && <CreateDialog kind={creating} onClose={() => setCreating(null)} onDone={(id) => { setCreating(null); if (creating === 'link') void reload(); else nav(`/panel/${kind === 'page' ? 'pages' : 'posts'}/${id}`) }} categories={cats.data?.items ?? []} />}
      {me && null}
    </>
  )
}

/** 新增：按「建立」才寫入資料庫（重新整理或預先載入都不會多一筆） */
function CreateDialog({ kind, onClose, onDone, categories }: { kind: 'page' | 'post' | 'link'; onClose: () => void; onDone: (id: number) => void; categories: Term[] }) {
  const ui = useUI()
  const [title, setTitle] = useState('')
  const [url, setUrl] = useState('https://')
  const [templateId, setTemplateId] = useState<number | ''>('')
  const [categoryId, setCategoryId] = useState<number | ''>('')
  const { errors, setErrors, take } = useErrors()
  const tpl = useLoad(() => (kind === 'link' ? Promise.resolve({ items: [] }) : api.get<{ items: { id: number; name: string; description: string }[] }>('/panel/templates', { type: kind, active: 1 }).catch(() => ({ items: [] }))), [kind])
  const label = kind === 'page' ? '頁面' : kind === 'post' ? '文章' : '外部連結'
  const submit = async () => {
    const e: Record<string, string> = {}
    if (!title.trim()) e.title = '請輸入標題'
    if (kind === 'link' && !/^https?:\/\/\S+\.\S+/.test(url)) e.url = '請輸入完整網址，例如 https://www.example.org'
    setErrors(e)
    if (Object.keys(e).length) return
    try {
      const r = await api.post<{ id: number; message: string }>('/panel/contents', { kind, title, templateId: templateId || null, url: kind === 'link' ? url : undefined, categoryId: categoryId || null })
      ui.ok(r.message); onDone(r.id)
    } catch (err) { take(err); ui.fail(err) }
  }
  return (
    <Modal onClose={onClose} labelledBy="cd-t">
      <DialogHead id="cd-t" title={`新增${label}`} desc={kind === 'link' ? '外部連結會出現在文章列表，點了直接開啟另一個網站，存檔就會上線。' : '先取個標題，建立後會進入編輯器排版。'} onClose={onClose} />
      <form className="dialog-b stack" onSubmit={(e) => { e.preventDefault(); void submit() }} noValidate>
        <FormErrors errors={Object.keys(errors).length > 1 ? errors : {}} />
        <Field label="標題" required htmlFor="cd-title" error={errors.title}><input id="cd-title" className="input" autoFocus value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} {...invalid(errors, 'title')} /></Field>
        {kind === 'link' && <Field label="網址" required htmlFor="cd-url" error={errors.url}><input id="cd-url" className="input" type="url" value={url} onChange={(e) => setUrl(e.target.value)} {...invalid(errors, 'url')} /></Field>}
        {kind !== 'page' && <Field label="分類" htmlFor="cd-cat" help="沒選會放在「未分類」。"><select id="cd-cat" className="select" value={categoryId} onChange={(e) => setCategoryId(e.target.value ? +e.target.value : '')}><option value="">未分類</option>{categories.filter((c) => c.slug !== 'uncategorized').map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>}
        {kind !== 'link' && !!tpl.data?.items.length && (
          <Field label="從模板開始" htmlFor="cd-tpl" help="模板會帶入預先排好的版面，之後可以自由修改。">
            <select id="cd-tpl" className="select" value={templateId} onChange={(e) => setTemplateId(e.target.value ? +e.target.value : '')}>
              <option value="">空白{label}</option>{tpl.data.items.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
          </Field>
        )}
        <button type="submit" hidden />
      </form>
      <div className="dialog-f"><Button onClick={onClose}>取消</Button><Button variant="primary" onClick={submit}>{kind === 'link' ? '建立並上線' : '建立並開始編輯'}</Button></div>
    </Modal>
  )
}
