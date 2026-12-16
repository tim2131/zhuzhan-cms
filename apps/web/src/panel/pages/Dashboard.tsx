// 儀表板：依角色顯示需要處理的事（待審核、被退回、注意事項），以及快速新增
import { Link, useNavigate } from 'react-router'
import { AlertTriangle, ArrowRight, CheckCircle2, Eye, FilePlus2, FileText, Image, Info, Inbox, LogIn, Newspaper, Sparkles, Upload, Users } from 'lucide-react'
import { api } from '../../lib/api'
import { useLoad } from '../../lib/hooks'
import { useSession } from '../../lib/session'
import type { AiCatalog, ListItem } from '../../lib/types'
import { ago, Button, Empty, StatusBadge, useUI } from '../../ui/ui'
import { useCrumbs } from '../Layout'

interface Dash { pages?: number; posts?: number; media?: number; users?: number; views: number; myDrafts?: ListItem[]; reviews?: ListItem[]; recent: ListItem[]; logins: { message: string; at: string; ip: string }[]; notices: { level: 'warn' | 'info'; text: string; to?: string }[] }

export default function Dashboard() {
  const { me, can } = useSession()
  const ui = useUI()
  const nav = useNavigate()
  useCrumbs([{ label: '儀表板' }])
  const { data } = useLoad(() => api.get<Dash>('/panel/dashboard'), [])
  const hour = Number(new Intl.DateTimeFormat('en', { hour: 'numeric', hour12: false, timeZone: 'Asia/Taipei' }).format(new Date()))
  const hello = hour < 11 ? '早安' : hour < 18 ? '午安' : '晚安'
  // 有權限、站台開啟且伺服器設定了供應商，才顯示「用 AI 建立頁面」
  const { data: ai } = useLoad(() => (can('ai.use') && can('page.edit') ? api.get<AiCatalog>('/panel/ai/catalog').catch(() => null) : Promise.resolve(null)), [])
  const aiReady = !!(ai?.enabled && ai.canUse && ai.configured)
  const create = async (kind: 'page' | 'post', withAi = false) => {
    try { const r = await api.post<{ id: number }>('/panel/contents', { kind, title: kind === 'page' ? '未命名頁面' : '未命名文章' }); nav(`/panel/${kind === 'page' ? 'pages' : 'posts'}/${r.id}${withAi ? '?ai=1' : ''}`) } catch (e) { ui.fail(e) }
  }
  const editLink = (i: ListItem) => `/panel/${i.kind === 'page' ? 'pages' : 'posts'}/${i.id}`
  const stats = [
    can('page.view') && { k: '頁面', v: data?.pages, icon: <FileText />, to: '/panel/pages' },
    can('post.view') && { k: can('content.others') ? '文章' : '我的文章', v: data?.posts, icon: <Newspaper />, to: '/panel/posts' },
    can('media.view') && { k: '媒體檔案', v: data?.media, icon: <Image />, to: '/panel/media' },
    can('user.view') && { k: '啟用中的帳號', v: data?.users, icon: <Users />, to: '/panel/users' },
    { k: '內容總瀏覽', v: data?.views, icon: <Eye /> },
  ].filter(Boolean) as { k: string; v?: number; icon: React.ReactNode; to?: string }[]

  return (
    <>
      <div className="page-head">
        <div><h1>{hello}，{me!.name}</h1><p className="desc">目前在「{me!.site.name}」，身分是{me!.roleLabel}。</p></div>
      </div>
      {!!data?.notices.length && (
        <div className="stack" style={{ gap: 8, marginBottom: 16 }}>
          {data.notices.map((n, i) => (
            <div key={i} className={`notice ${n.level === 'warn' ? 'warn' : ''}`}>{n.level === 'warn' ? <AlertTriangle /> : <Info />}<span style={{ flex: 1 }}>{n.text}</span>{n.to && <Link to={n.to} className="row" style={{ whiteSpace: 'nowrap', fontWeight: 600 }}>前往處理<ArrowRight size={14} /></Link>}</div>
          ))}
        </div>
      )}
      <div className="stat-grid" style={{ marginBottom: 16 }}>
        {stats.map((s) => {
          const inner = <div className="stat"><span className="k">{s.icon}{s.k}</span><span className="v">{s.v === undefined ? <span className="skeleton" style={{ display: 'block', width: 60, height: 28 }} /> : s.v.toLocaleString('zh-TW')}</span></div>
          return s.to ? <Link key={s.k} to={s.to} className="card" style={{ color: 'inherit', textDecoration: 'none' }}>{inner}</Link> : <div key={s.k} className="card">{inner}</div>
        })}
      </div>

      <div className="grid-2" style={{ alignItems: 'start' }}>
        <div className="stack">
          {data?.reviews && (
            <section className="card">
              <div className="card-h"><h2>等你審核</h2>{data.reviews.length > 0 && <span className="badge warn">{data.reviews.length} 篇</span>}<span className="spacer" /><Link to="/panel/posts?status=pending" className="muted" style={{ fontSize: 13 }}>全部</Link></div>
              {data.reviews.length ? data.reviews.map((i) => (
                <Link key={i.id} to={`/panel/posts/${i.id}`} className="list-item"><Inbox size={18} className="faint" /><div style={{ flex: 1, minWidth: 0 }}><div className="t truncate">{i.title}</div><div className="s">{i.author.name} 送審・{ago(i.updatedAt)}{i.hasPending ? '・修改已上線的文章' : ''}</div></div><ArrowRight size={16} className="faint" /></Link>
              )) : <Empty icon={<CheckCircle2 />} title="沒有待審核的文章">投稿者送審後會出現在這裡。</Empty>}
            </section>
          )}
          {data?.myDrafts && (
            <section className="card">
              <div className="card-h"><h2>我的草稿與修改稿</h2></div>
              {data.myDrafts.length ? data.myDrafts.map((i) => (
                <Link key={i.id} to={editLink(i)} className="list-item"><div style={{ flex: 1, minWidth: 0 }}><div className="t truncate">{i.title}</div><div className="s">{i.rejectReason ? `退回原因：${i.rejectReason}` : `更新於 ${ago(i.updatedAt)}`}</div></div><StatusBadge status={i.hasPending && i.status === 'publish' ? 'draft' : i.status} /></Link>
              )) : <Empty icon={<FileText />} title="沒有進行中的草稿" />}
            </section>
          )}
          <section className="card">
            <div className="card-h"><h2>最近更新</h2></div>
            {data?.recent.length ? data.recent.map((i) => (
              <Link key={i.id} to={editLink(i)} className="list-item"><span className="badge no-dot">{i.kind === 'page' ? '頁面' : '文章'}</span><div style={{ flex: 1, minWidth: 0 }}><div className="t truncate">{i.title}</div><div className="s">{i.author.name}・{ago(i.updatedAt)}</div></div><StatusBadge status={i.status} /></Link>
            )) : data ? <Empty icon={<FileText />} title="還沒有內容" /> : null}
          </section>
        </div>
        <div className="stack">
          <section className="card">
            <div className="card-h"><h2>快速新增</h2></div>
            <div className="card-b quick">
              {aiReady && <Button plain className="quick-ai" onClick={() => create('page', true)}><Sparkles /><span><span className="quick-ai-t">用 AI 建立頁面</span><span className="quick-ai-s">說一句需求，AI 幫你排好版面，不滿意可以一鍵復原</span></span><ArrowRight className="quick-ai-go" /></Button>}
              {can('page.edit') && <Button plain onClick={() => create('page')}><FilePlus2 />新增頁面</Button>}
              {can('post.edit') && <Button plain onClick={() => create('post')}><Newspaper />寫一篇文章</Button>}
              {can('media.upload') && can('media.view') && <Button plain onClick={() => nav('/panel/media?upload=1')}><Upload />上傳檔案</Button>}
              {can('user.manage') && <Button plain onClick={() => nav('/panel/users?new=1')}><Users />新增帳號</Button>}
            </div>
          </section>
          <section className="card">
            <div className="card-h"><h2>我的登入紀錄</h2><span className="spacer" /><span className="help">不是你本人操作請立即改密碼</span></div>
            {data?.logins.map((l, i) => (
              <div key={i} className="list-item"><LogIn size={16} className="faint" /><div style={{ flex: 1 }}><div className="t" style={{ fontWeight: 500 }}>{l.message}</div><div className="s num">{ago(l.at)}・IP {l.ip}</div></div></div>
            ))}
          </section>
        </div>
      </div>
    </>
  )
}
