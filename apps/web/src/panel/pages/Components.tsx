// 多站台元件管理：決定每個子站台可以用哪些元件（編輯器能不能拖、前台要不要顯示）
import { useState } from 'react'
import { Puzzle } from 'lucide-react'
import { api } from '../../lib/api'
import { useLoad } from '../../lib/hooks'
import { Button, Empty, Switch, useUI } from '../../ui/ui'
import { SiteMark } from '../brand'
import { useCrumbs } from '../Layout'

interface D { categories: Record<string, string>; components: { key: string; label: string; category: string }[]; sites: { id: number; code: string; name: string; items: Record<string, { enabled: boolean; editor: boolean; render: boolean }> }[] }

export default function Components() {
  useCrumbs([{ label: '元件管理' }])
  const ui = useUI()
  const { data, reload } = useLoad(() => api.get<D>('/panel/components'), [])
  const [siteId, setSiteId] = useState<number | null>(null)
  if (!data) return null
  if (!data.sites.length) return <Empty icon={<Puzzle />} title="還沒有子站台">新增子站台後，可以在這裡決定每個站台能用哪些元件。</Empty>
  const site = data.sites.find((s) => s.id === siteId) ?? data.sites[0]
  const set = async (keys: string[], v: { enabled: boolean; editor: boolean; render: boolean }) => {
    try { const r = await api.put<{ message: string }>('/panel/components', { siteIds: [site.id], components: keys, ...v }); ui.ok(r.message); await reload() } catch (e) { ui.fail(e) }
  }
  const cats = Object.entries(data.categories)
  return (
    <>
      <div className="page-head"><div><h1>元件管理</h1><p className="desc">子站台用不到的元件可以關掉：關掉後編輯器看不到，前台已經放上去的也不會顯示，資料都保留，重新開啟就恢復。</p></div></div>
      <div className="chips" style={{ marginBottom: 16 }}>{data.sites.map((s) => <button key={s.id} type="button" className="chip" aria-pressed={s.id === site.id} onClick={() => setSiteId(s.id)}><SiteMark code={s.code} size={20} />{s.name}</button>)}</div>
      <div className="stack">
        {cats.map(([cat, label]) => {
          const comps = data.components.filter((c) => c.category === cat)
          return (
            <section key={cat} className="card">
              <div className="card-h"><h2>{label}</h2><span className="spacer" /><Button size="sm" onClick={() => set(comps.map((c) => c.key), { enabled: true, editor: true, render: true })}>全部開啟</Button></div>
              <div className="table-wrap"><table className="table t-comp"><thead><tr><th>元件</th><th>啟用</th><th>編輯器可用</th><th>前台顯示</th></tr></thead><tbody>
                {comps.map((c) => { const v = site.items[c.key]; return (
                  <tr key={c.key}>
                    <td><b>{c.label}</b><div className="sub mono">{c.key}</div></td>
                    <td><Switch checked={v.enabled} onChange={(on) => set([c.key], on ? { enabled: true, editor: true, render: true } : { enabled: false, editor: false, render: false })} label={<span className="sr-only">{c.label}啟用</span>} /></td>
                    <td><Switch checked={v.editor} disabled={!v.enabled} onChange={(on) => set([c.key], { ...v, editor: on })} label={<span className="sr-only">{c.label}編輯器可用</span>} /></td>
                    <td><Switch checked={v.render} disabled={!v.enabled} onChange={(on) => set([c.key], { ...v, render: on })} label={<span className="sr-only">{c.label}前台顯示</span>} /></td>
                  </tr>) })}
              </tbody></table></div>
            </section>
          )
        })}
      </div>
    </>
  )
}
