import { lazy, Suspense, useEffect, type ReactNode } from 'react'
import { BrowserRouter, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router'
import { SessionProvider, useSession } from './lib/session'
import { setTabSite } from './lib/site'
import { UIProvider } from './ui/ui'
import WakeScreen from './ui/WakeScreen'
import PanelLayout from './panel/Layout'
import Login from './panel/pages/Login'

const Dashboard = lazy(() => import('./panel/pages/Dashboard'))
const Profile = lazy(() => import('./panel/pages/Profile'))
const ContentList = lazy(() => import('./panel/pages/ContentList'))
const Editor = lazy(() => import('./panel/editor/Editor'))
const Revisions = lazy(() => import('./panel/pages/Revisions'))
const Templates = lazy(() => import('./panel/pages/Templates'))
const LayoutParts = lazy(() => import('./panel/pages/LayoutParts'))
const MediaLib = lazy(() => import('./panel/pages/Media'))
const Terms = lazy(() => import('./panel/pages/Terms'))
const Navbars = lazy(() => import('./panel/pages/Navbars'))
const NavbarEdit = lazy(() => import('./panel/pages/NavbarEdit'))
const Feeds = lazy(() => import('./panel/pages/Feeds'))
const FeedEdit = lazy(() => import('./panel/pages/FeedEdit'))
const Users = lazy(() => import('./panel/pages/Users'))
const UserSettings = lazy(() => import('./panel/pages/UserSettings'))
const Permissions = lazy(() => import('./panel/pages/Permissions'))
const Logs = lazy(() => import('./panel/pages/Logs'))
const WebSettings = lazy(() => import('./panel/pages/WebSettings'))
const StylePage = lazy(() => import('./panel/pages/Style'))
const Sites = lazy(() => import('./panel/pages/Sites'))
const Components = lazy(() => import('./panel/pages/Components'))
const Help = lazy(() => import('./panel/pages/Help'))
const SiteApp = lazy(() => import('./site/SiteApp'))
const Preview = lazy(() => import('./site/Preview'))

function Loading() { return <div style={{ minHeight: '50vh', display: 'grid', placeItems: 'center' }}><span className="skeleton" style={{ width: 120 }} /></div> }

/** 後台：沒登入導到登入頁（記住原本的網址）；需要改密碼時只能到個人專區；網址帶 ?site=代號 就先換到那個站台 */
function Guard({ children }: { children: ReactNode }) {
  const { ready, me, refresh } = useSession()
  const loc = useLocation()
  const nav = useNavigate()
  const sp = new URLSearchParams(loc.search)
  const want = sp.get('site')
  useEffect(() => {
    if (!me || !want) return
    sp.delete('site')
    const clean = { pathname: loc.pathname, search: sp.toString(), hash: loc.hash }
    const go = async () => {
      if (want !== me.site.code && me.sites.some((s) => s.code === want)) { setTabSite(want); await refresh() }
      nav(clean, { replace: true })
    }
    void go()
  }, [me, want]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!ready || (me && want)) return <Loading />
  if (!me) return <Navigate to={`/panel/login?next=${encodeURIComponent(loc.pathname + loc.search)}`} replace />
  if (me.mustChange && loc.pathname !== '/panel/profile') return <Navigate to="/panel/profile?force=1" replace />
  return <>{children}</>
}

export default function App() {
  return (
    <BrowserRouter>
      <SessionProvider>
        <UIProvider>
          <Suspense fallback={<Loading />}>
            <Routes>
              <Route path="/panel/login" element={<Login />} />
              {/* 編輯器是全螢幕，不套後台外框 */}
              <Route path="/panel/pages/:id" element={<Guard><Editor kind="page" /></Guard>} />
              <Route path="/panel/posts/:id" element={<Guard><Editor kind="post" /></Guard>} />
              <Route path="/panel/templates/:id" element={<Guard><Editor kind="template" /></Guard>} />
              <Route path="/panel" element={<Guard><PanelLayout /></Guard>}>
                <Route index element={<Dashboard />} />
                <Route path="profile" element={<Profile />} />
                <Route path="pages" element={<ContentList kind="page" />} />
                <Route path="posts" element={<ContentList kind="post" />} />
                <Route path="pages/:id/revisions" element={<Revisions entity="content" />} />
                <Route path="posts/:id/revisions" element={<Revisions entity="content" />} />
                <Route path="templates/:id/revisions" element={<Revisions entity="template" />} />
                <Route path="templates" element={<Templates />} />
                <Route path="layout" element={<LayoutParts />} />
                <Route path="media" element={<MediaLib />} />
                <Route path="terms" element={<Terms />} />
                <Route path="navbars" element={<Navbars />} />
                <Route path="navbars/:id" element={<NavbarEdit />} />
                <Route path="banners" element={<Feeds type="banner" />} />
                <Route path="banners/:id" element={<FeedEdit type="banner" />} />
                <Route path="marquees" element={<Feeds type="marquee" />} />
                <Route path="marquees/:id" element={<FeedEdit type="marquee" />} />
                <Route path="users" element={<Users />} />
                <Route path="user-settings" element={<UserSettings />} />
                <Route path="permissions" element={<Permissions />} />
                <Route path="logs" element={<Logs />} />
                <Route path="settings" element={<WebSettings />} />
                <Route path="style" element={<StylePage />} />
                <Route path="sites" element={<Sites />} />
                <Route path="components" element={<Components />} />
                <Route path="help" element={<Help />} />
                <Route path="*" element={<Navigate to="/panel" replace />} />
              </Route>
              <Route path="/preview/:key" element={<Preview />} />
              <Route path="/t/:site/*" element={<SiteApp />} />
              <Route path="/*" element={<SiteApp />} />
            </Routes>
          </Suspense>
          <WakeScreen />
        </UIProvider>
      </SessionProvider>
    </BrowserRouter>
  )
}
