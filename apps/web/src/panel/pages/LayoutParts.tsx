// 版面配置：頁首與頁尾（全站共用），各有修訂版本
import { Link } from 'react-router'
import { History, Info, PenLine } from 'lucide-react'
import { api } from '../../lib/api'
import { useLoad } from '../../lib/hooks'
import { useSession } from '../../lib/session'
import type { Body } from '../../lib/types'
import { ago } from '../../ui/ui'
import RenderFrame from '../../site/RenderFrame'
import { useCrumbs } from '../Layout'

interface Part { id: number; name: string; updatedAt: string; author: string; revisionCount: number }

export default function LayoutParts() {
  useCrumbs([{ label: '頁首與頁尾' }])
  const { me } = useSession()
  const { data } = useLoad(() => api.get<{ header: Part; footer: Part }>('/panel/layout'), [])
  const bodies = useLoad(async () => (data ? { header: (await api.get<{ body: Body }>(`/panel/templates/${data.header.id}`)).body, footer: (await api.get<{ body: Body }>(`/panel/templates/${data.footer.id}`)).body } : null), [data])
  return (
    <>
      <div className="page-head"><div><h1>頁首與頁尾</h1><p className="desc">每一頁上方與下方共用的區塊。改這裡會一次更新全站所有頁面與文章。</p></div></div>
      <div className="notice" style={{ marginBottom: 16 }}><Info />選單項目（有哪些連結、順序、子選單）在「<Link to="/panel/navbars">導覽列</Link>」管理；這裡設定的是導覽列放在哪裡、長什麼樣子。</div>
      <div className="stack">
        {(['header', 'footer'] as const).map((k) => {
          const p = data?.[k]
          return (
            <section key={k} className="card">
              <div className="card-h" style={{ flexWrap: 'wrap' }}>
                <h2>{k === 'header' ? '頁首' : '頁尾'}</h2>
                {p && <span className="muted" style={{ fontSize: 13 }}>{p.author ? `${p.author}・` : ''}更新於 {ago(p.updatedAt)}</span>}
                <span className="spacer" />
                {p && <Link className="btn btn-sm" to={`/panel/templates/${p.id}/revisions`}><History /><span>修訂版本{p.revisionCount ? `（${p.revisionCount}）` : ''}</span></Link>}
                {p && <Link className="btn btn-sm btn-primary" to={`/panel/templates/${p.id}`}><PenLine /><span>編輯{k === 'header' ? '頁首' : '頁尾'}</span></Link>}
              </div>
              {bodies.data && me ? <RenderFrame title={k === 'header' ? '頁首預覽' : '頁尾預覽'} html={bodies.data[k].html} css={bodies.data[k].css} theme={me.site.theme} site={me.site.code} height="auto" /> : <div className="card-b"><div className="skeleton" style={{ height: 80 }} /></div>}
            </section>
          )
        })}
      </div>
    </>
  )
}
