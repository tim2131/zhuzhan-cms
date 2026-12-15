// 導覽列編輯：三層樹狀，拖曳或用按鈕調整順序與層級（鍵盤也能操作）
import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { AlertTriangle, ArrowDown, ArrowUp, ExternalLink, GripVertical, IndentDecrease, IndentIncrease, PenLine, Plus, Trash2 } from 'lucide-react'
import { api } from '../../lib/api'
import { useDebounced, useErrors, useLoad, useUnsavedGuard } from '../../lib/hooks'
import { useSession } from '../../lib/session'
import type { Media } from '../../lib/types'
import { Button, DialogHead, Field, FormErrors, invalid, Modal, Seg, useUI } from '../../ui/ui'
import MediaPicker from '../shared/MediaPicker'
import { useCrumbs } from '../Layout'

type T = 'page' | 'post' | 'category' | 'url' | 'heading'
interface Node { key: string; title: string; type: T; refId: number | null; url: string | null; target?: { title: string; hidden: string | null; status?: string } | null; children: Node[] }
const TYPE: Record<T, string> = { page: '頁面', post: '文章', category: '文章分類', url: '網址', heading: '純標題（不能點）' }
let seq = 0
const k = () => `n${++seq}`
const withKeys = (ns: Omit<Node, 'key'>[]): Node[] => ns.map((n) => ({ ...n, key: k(), children: withKeys(n.children as Omit<Node, 'key'>[]) }))
const strip = (ns: Node[]): unknown[] => ns.map((n) => ({ title: n.title, type: n.type, refId: n.refId, url: n.url, children: strip(n.children) }))
const depthOf = (n: Node): number => 1 + Math.max(0, ...n.children.map(depthOf))

export default function NavbarEdit() {
  const { id } = useParams()
  const ui = useUI()
  const nav = useNavigate()
  const { me } = useSession()
  const { data } = useLoad(() => api.get<{ id: number; title: string; status: string; brandMode: string; brandText: string; brandMediaId: number | null; items: Omit<Node, 'key'>[]; usedIn: string[] }>(`/panel/navbars/${id}`), [id])
  const [meta, setMeta] = useState({ title: '', status: 'active', brandMode: 'text', brandText: '', brandMediaId: null as number | null })
  const [brandSrc, setBrandSrc] = useState<string | null>(null)
  const [tree, setTree] = useState<Node[]>([])
  const [dirty, setDirty] = useState(false)
  const [edit, setEdit] = useState<{ node: Node | null; parent: string | null } | null>(null)
  const [picker, setPicker] = useState(false)
  const dragKey = useRef<string | null>(null)
  const [drop, setDrop] = useState<{ key: string; mode: 'before' | 'inside' } | null>(null)
  const { errors, take, clear } = useErrors()
  useUnsavedGuard(dirty)
  useCrumbs([{ label: '導覽列', to: '/panel/navbars' }, { label: data?.title ?? '…' }])
  useEffect(() => { if (data) { setMeta({ title: data.title, status: data.status, brandMode: data.brandMode, brandText: data.brandText, brandMediaId: data.brandMediaId }); setTree(withKeys(data.items)); setDirty(false) } }, [data])
  const change = (t: Node[]) => { setTree(t); setDirty(true) }

  // 樹的操作
  const find = (ns: Node[], key: string, parent: Node[] = ns): { list: Node[]; i: number } | null => {
    for (let i = 0; i < ns.length; i++) { if (ns[i].key === key) return { list: ns, i }; const r = find(ns[i].children, key, ns[i].children); if (r) return r }
    void parent; return null
  }
  const level = (ns: Node[], key: string, d = 1): number => { for (const n of ns) { if (n.key === key) return d; const r = level(n.children, key, d + 1); if (r) return r } return 0 }
  const clone = () => structuredClone(tree) as Node[]
  const move = (key: string, dir: -1 | 1) => { const t = clone(); const f = find(t, key)!; const j = f.i + dir; if (j < 0 || j >= f.list.length) return; [f.list[f.i], f.list[j]] = [f.list[j], f.list[f.i]]; change(t) }
  const indent = (key: string) => {
    const t = clone(); const f = find(t, key)!; if (f.i === 0) return
    const node = f.list[f.i], prev = f.list[f.i - 1]
    if (level(t, prev.key) + depthOf(node) > 3) { ui.toast('warn', '導覽列最多 3 層'); return }
    f.list.splice(f.i, 1); prev.children.push(node); change(t)
  }
  const outdent = (key: string) => {
    const t = clone()
    const walk = (ns: Node[]): boolean => { for (let i = 0; i < ns.length; i++) { const c = ns[i].children.findIndex((x) => x.key === key); if (c >= 0) { const [node] = ns[i].children.splice(c, 1); ns.splice(i + 1, 0, node); return true } if (walk(ns[i].children)) return true } return false }
    if (walk(t)) change(t)
  }
  const remove = async (n: Node) => {
    if (n.children.length && !(await ui.confirm({ title: `刪除「${n.title}」？`, body: `底下的 ${n.children.length} 個子項目也會一起刪除。`, confirm: '刪除', tone: 'danger' }))) return
    const t = clone(); const f = find(t, n.key)!; f.list.splice(f.i, 1); change(t)
  }
  const onDrop = (target: string, mode: 'before' | 'inside') => {
    const from = dragKey.current; dragKey.current = null; setDrop(null)
    if (!from || from === target) return
    const t = clone(); const f = find(t, from)!; const node = f.list[f.i]
    if (find(node.children, target)) return // 不能放進自己的子項目
    const d = level(t, target) + (mode === 'inside' ? 1 : 0)
    if (d - 1 + depthOf(node) > 3) { ui.toast('warn', '導覽列最多 3 層'); return }
    f.list.splice(f.i, 1)
    const g = find(t, target)!
    if (mode === 'inside') g.list[g.i].children.push(node); else g.list.splice(g.i, 0, node)
    change(t)
  }
  const save = async () => {
    clear()
    try { const r = await api.put<{ message: string }>(`/panel/navbars/${id}`, { ...meta, items: strip(tree) }); ui.ok(r.message); setDirty(false); const d = await api.get<{ items: Omit<Node, 'key'>[] }>(`/panel/navbars/${id}`); setTree(withKeys(d.items)) } catch (e) { take(e); ui.fail(e) }
  }
  const upsert = (n: Node, parent: string | null) => {
    const t = clone()
    const f = find(t, n.key)
    if (f) f.list[f.i] = { ...n, children: f.list[f.i].children }
    else if (parent) find(t, parent)!.list[find(t, parent)!.i].children.push(n)
    else t.push(n)
    change(t); setEdit(null)
  }
  const Row = ({ n, d }: { n: Node; d: number }) => {
    const f = find(tree, n.key)!
    return (
      <li>
        <div className={`tree-node${n.target?.hidden ? ' is-hidden' : ''}${drop?.key === n.key ? ` drop-${drop.mode}` : ''}`} draggable
          onDragStart={(e) => { dragKey.current = n.key; e.dataTransfer.effectAllowed = 'move' }}
          onDragOver={(e) => { e.preventDefault(); const r = e.currentTarget.getBoundingClientRect(); setDrop({ key: n.key, mode: e.clientY - r.top < r.height / 2 || d >= 3 ? 'before' : 'inside' }) }}
          onDragLeave={() => setDrop(null)} onDrop={(e) => { e.preventDefault(); onDrop(n.key, drop?.mode ?? 'before') }}>
          <span className="grip" aria-hidden><GripVertical /></span>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div className="row" style={{ gap: 6 }}><b className="truncate">{n.title}</b><span className="badge no-dot" style={{ height: 20 }}>{TYPE[n.type].replace('（不能點）', '')}</span>{n.target?.hidden && <span className="badge warn" title={n.target.hidden}>前台已隱藏</span>}</div>
            <div className="muted truncate" style={{ fontSize: 12.5 }}>{n.type === 'url' ? n.url : n.type === 'heading' ? (n.children.length ? '展開子選單' : '沒有子項目，前台不會顯示') : n.target ? `${n.target.title}${n.target.hidden ? `：${n.target.hidden}` : ''}` : '請選擇目標'}</div>
          </div>
          <div className="row tree-acts" style={{ gap: 0 }}>
            <Button size="sm" variant="ghost" icon={<ArrowUp />} aria-label={`「${n.title}」上移`} disabled={f.i === 0} onClick={() => move(n.key, -1)} />
            <Button size="sm" variant="ghost" icon={<ArrowDown />} aria-label={`「${n.title}」下移`} disabled={f.i === f.list.length - 1} onClick={() => move(n.key, 1)} />
            <Button size="sm" variant="ghost" icon={<IndentIncrease />} aria-label={`「${n.title}」放到上一項底下`} disabled={f.i === 0 || d >= 3} onClick={() => indent(n.key)} />
            <Button size="sm" variant="ghost" icon={<IndentDecrease />} aria-label={`「${n.title}」移到上一層`} disabled={d === 1} onClick={() => outdent(n.key)} />
            <Button size="sm" variant="ghost" icon={<PenLine />} aria-label={`編輯「${n.title}」`} onClick={() => setEdit({ node: n, parent: null })} />
            {d < 3 && <Button size="sm" variant="ghost" icon={<Plus />} aria-label={`在「${n.title}」底下新增子項目`} onClick={() => setEdit({ node: null, parent: n.key })} />}
            <Button size="sm" variant="ghost" icon={<Trash2 />} aria-label={`刪除「${n.title}」`} onClick={() => remove(n)} />
          </div>
        </div>
        {n.children.length > 0 && <ul className="tree">{n.children.map((c) => <Row key={c.key} n={c} d={d + 1} />)}</ul>}
      </li>
    )
  }
  const hiddenCount = (ns: Node[]): number => ns.reduce((a, n) => a + (n.target?.hidden ? 1 : 0) + hiddenCount(n.children), 0)
  return (
    <>
      <div className="page-head">
        <div><h1>{meta.title || '導覽列'}</h1><p className="desc">{data?.usedIn.length ? `正在 ${data.usedIn.join('、')} 使用。` : '還沒有放進頁首。'}儲存後前台立即更新。</p></div>
        <div className="actions"><Button onClick={() => nav('/panel/navbars')}>返回</Button><a className="btn" href={me?.site.isMain ? '/' : `/t/${me?.site.code}/`} target="_blank" rel="noopener"><ExternalLink /><span>看前台</span></a><Button variant="primary" disabled={!dirty} onClick={save}>儲存</Button></div>
      </div>
      <FormErrors errors={errors} />
      <div className="split-side" style={{ ['--side' as string]: '340px' }}>
        <section className="card">
          <div className="card-h"><h2>選單項目</h2><span className="spacer" /><Button size="sm" icon={<Plus />} onClick={() => setEdit({ node: null, parent: null })}>新增項目</Button></div>
          <div className="card-b">
            {hiddenCount(tree) > 0 && <div className="notice warn" style={{ marginBottom: 12 }}><AlertTriangle />有 {hiddenCount(tree)} 個項目連到未公開或已刪除的內容，前台會先隱藏（有子選單的改成純標題）；內容重新發布後會自動出現。</div>}
            <p className="help" style={{ marginBottom: 12 }}>拖曳到項目上半部會放在它前面，拖到下半部會變成它的子項目。也可以用右邊的箭頭與縮排按鈕。最多 3 層。</p>
            {tree.length ? <ul className="tree">{tree.map((n) => <Row key={n.key} n={n} d={1} />)}</ul> : <div className="empty">還沒有項目</div>}
          </div>
        </section>
        <section className="card">
          <div className="card-h"><h2>設定</h2></div>
          <div className="card-b stack">
            <Field label="名稱" htmlFor="nv-t" error={errors.title}><input id="nv-t" className="input" value={meta.title} onChange={(e) => { setMeta({ ...meta, title: e.target.value }); setDirty(true) }} {...invalid(errors, 'title')} /></Field>
            <Field label="狀態"><Seg label="狀態" value={meta.status} onChange={(v) => { setMeta({ ...meta, status: v }); setDirty(true) }} options={[{ value: 'active', label: '啟用' }, { value: 'disabled', label: '停用' }]} /></Field>
            <Field label="左邊的品牌標誌"><Seg label="品牌標誌" value={meta.brandMode} onChange={(v) => { setMeta({ ...meta, brandMode: v }); setDirty(true) }} options={[{ value: 'text', label: '文字' }, { value: 'image', label: '圖片／Logo' }, { value: 'none', label: '不顯示' }]} /></Field>
            {meta.brandMode === 'text' && <Field label="品牌文字" htmlFor="nv-b"><input id="nv-b" className="input" value={meta.brandText} onChange={(e) => { setMeta({ ...meta, brandText: e.target.value }); setDirty(true) }} maxLength={60} /></Field>}
            {meta.brandMode === 'image' && <Field label="標誌圖片" help={meta.brandMediaId ? '這個導覽列使用自己選的圖片。建議高度 80px 以上的 PNG，替代文字請填單位名稱。' : <>目前使用<Link to="/panel/settings#brand">網站設定</Link>裡的網站 Logo；也可以替這個導覽列另選圖片。</>}><div className="row wrap"><Button onClick={() => setPicker(true)}>{meta.brandMediaId ? '更換圖片' : '另選圖片'}</Button>{meta.brandMediaId && <Button variant="ghost" onClick={() => { setMeta({ ...meta, brandMediaId: null }); setBrandSrc(null); setDirty(true) }}>改用網站 Logo</Button>}{brandSrc && <img src={brandSrc} alt="" style={{ maxHeight: 48 }} />}</div></Field>}
          </div>
        </section>
      </div>
      {edit && <ItemDialog node={edit.node} onClose={() => setEdit(null)} onSave={(n) => upsert(n, edit.parent)} />}
      {picker && <MediaPicker onClose={() => setPicker(false)} onPick={(m: Media) => { setMeta({ ...meta, brandMediaId: m.id }); setBrandSrc(m.src); setDirty(true) }} />}
    </>
  )
}

/** 新增／編輯選單項目：目標清單只列最新 50 筆，其餘用關鍵字搜尋 */
function ItemDialog({ node, onClose, onSave }: { node: Node | null; onClose: () => void; onSave: (n: Node) => void }) {
  const [type, setType] = useState<T>(node?.type ?? 'page')
  const [title, setTitle] = useState(node?.title ?? '')
  const [refId, setRefId] = useState<number | null>(node?.refId ?? null)
  const [url, setUrl] = useState(node?.url ?? '')
  const [q, setQ] = useState('')
  const dq = useDebounced(q)
  const { errors, setErrors } = useErrors()
  const opts = useLoad(async () => {
    if (type === 'page' || type === 'post') return (await api.get<{ items: { id: number; title: string; status: string }[] }>('/panel/contents/lookup', { kind: type, q: dq, include: refId ?? undefined })).items
    if (type === 'category') return (await api.get<{ items: { id: number; name: string }[] }>('/panel/terms', { taxonomy: 'post_category', q: dq })).items.map((c) => ({ id: c.id, title: c.name, status: 'publish' }))
    return []
  }, [type, dq])
  const go = () => {
    const e: Record<string, string> = {}
    if (!title.trim()) e.title = '請輸入選單文字'
    if ((type === 'page' || type === 'post' || type === 'category') && !refId) e.refId = '請選擇要連到的目標'
    if (type === 'url' && !/^(https?:\/\/\S+|\/\S*|#\S*|mailto:\S+|tel:[\d+\-()#\s]+)$/i.test(url)) e.url = '網址要以 https://、/、#、mailto: 或 tel: 開頭'
    setErrors(e); if (Object.keys(e).length) return
    const target = opts.data?.find((o) => o.id === refId)
    onSave({ key: node?.key ?? k(), title, type, refId: type === 'url' || type === 'heading' ? null : refId, url: type === 'url' ? url : null, target: target ? { title: target.title, hidden: target.status === 'publish' || target.status === 'password' ? null : '目標還沒公開' } : node?.target ?? null, children: node?.children ?? [] })
  }
  return (
    <Modal onClose={onClose} labelledBy="ni-t">
      <DialogHead id="ni-t" title={node ? '編輯選單項目' : '新增選單項目'} onClose={onClose} />
      <form className="dialog-b stack" onSubmit={(e) => { e.preventDefault(); go() }} noValidate>
        <Field label="類型"><select className="select" value={type} onChange={(e) => { setType(e.target.value as T); setRefId(null) }} aria-label="類型">{(Object.keys(TYPE) as T[]).map((t) => <option key={t} value={t}>{TYPE[t]}</option>)}</select></Field>
        {(type === 'page' || type === 'post' || type === 'category') && (
          <Field label={`連到哪個${TYPE[type]}`} required htmlFor="ni-s" error={errors.refId} help="清單只列最新 50 筆，找不到可以用關鍵字搜尋。">
            <input id="ni-s" className="input input-sm" placeholder="輸入關鍵字搜尋" value={q} onChange={(e) => setQ(e.target.value)} />
            <select className="select" size={6} style={{ height: 'auto' }} value={refId ?? ''} aria-label={`選擇${TYPE[type]}`} onChange={(e) => { const v = Number(e.target.value); setRefId(v); const o = opts.data?.find((x) => x.id === v); if (o && !title) setTitle(o.title) }} {...invalid(errors, 'refId')}>
              {opts.data?.map((o) => <option key={o.id} value={o.id}>{o.title}{o.status !== 'publish' && o.status !== 'password' ? '（未公開）' : ''}</option>)}
            </select>
          </Field>
        )}
        {type === 'url' && <Field label="網址" required htmlFor="ni-u" error={errors.url} help="外部網站會自動另開新視窗。"><input id="ni-u" className="input" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://" {...invalid(errors, 'url')} /></Field>}
        <Field label="選單上顯示的文字" required htmlFor="ni-t2" error={errors.title}><input id="ni-t2" className="input" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={80} {...invalid(errors, 'title')} /></Field>
        <button type="submit" hidden />
      </form>
      <div className="dialog-f"><Button onClick={onClose}>取消</Button><Button variant="primary" onClick={go}>{node ? '套用' : '加入選單'}</Button></div>
    </Modal>
  )
}
