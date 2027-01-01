// 操作說明：常見工作怎麼做（依角色顯示）
import { Link } from 'react-router'
import { BookOpen } from 'lucide-react'
import { useSession } from '../../lib/session'
import { useCrumbs } from '../Layout'

const TOPICS: { q: string; a: React.ReactNode; perm?: string }[] = [
  { q: '怎麼做一個新頁面？', a: <>到「<Link to="/panel/pages">頁面</Link>」按「新增頁面」，可以選一個整頁範本開始。進入編輯器後，從左邊把元件拖到畫布，點選元件後在右邊調整樣式與設定。完成後按「預覽」確認，再按「發布」。</>, perm: 'page.edit' },
  { q: '寫文章、送審', a: <>到「<Link to="/panel/posts">文章</Link>」按「寫文章」。投稿者寫好後按「送審」，管理者通過後就會出現在網站上。送審後又修改內容，系統會自動撤回送審，改好再送一次就好。</>, perm: 'post.edit' },
  { q: '改錯了怎麼辦？', a: '每次儲存都會留下版本。在編輯器上方按「修訂版本」，可以和目前的內容做畫面比對或逐字比對，選一版按「還原」。還原前的內容也會保留，隨時可以換回來。' },
  { q: '換網站的顏色與字型', a: <>到「<Link to="/panel/style">全站樣式</Link>」先選一組風格，再用表單微調，右邊會即時預覽。只想改某一塊，就在編輯器點選那個元件，用「樣式」面板調整，可以選只改這一個、這一頁同類或全站同類。</>, perm: 'setting.style' },
  { q: '選單（導覽列）', a: <>到「<Link to="/panel/navbars">導覽列</Link>」新增項目，連到頁面、文章分類或網址。拖曳就能調整順序與層級，最多 3 層。連到的頁面下架時，前台會自動先隱藏那個項目。</>, perm: 'nav.manage' },
  { q: '首頁輪播與公告跑馬燈', a: <>在「<Link to="/panel/banners">橫幅</Link>」與「<Link to="/panel/marquees">跑馬燈</Link>」管理圖片與文字，可以設定上下架日期。頁面上要放在哪裡，則在編輯器拖入「輪播橫幅」或「跑馬燈」元件後選擇。</>, perm: 'banner.manage' },
  { q: '圖片要注意什麼？', a: '每張圖片都要寫替代文字，描述圖片的內容（例如「學生在操場種樹」），視障朋友才知道圖片在說什麼。純裝飾的圖片可以留空。發布前的檢查會提醒你。' },
  { q: '同時管好幾個網站', a: <>點側欄最上面的站台名稱（手機、平板在畫面上方），就會列出你的所有站台。點名稱會換到那個站台，而且留在同一個功能，例如正在看文章，換過去就是那個站台的文章。每一列右邊的圖示可以直接看網站或寫文章。也可以按 Ctrl＋K 打站台名稱。想同時管兩個站台，就各開一個分頁，兩邊不會互相影響。要新增或停用站台，到「<Link to="/panel/sites">多站台</Link>」。</>, perm: 'tenant.manage' },
  { q: '看著網站直接改', a: <>登入後打開網站，最上面會有一條工具列：可以換站台、回後台、寫文章，或按「編輯這一頁」直接進編輯器。不想看到它，在後台右上角的帳號選單取消「看網站時顯示工具列」。</> },
  { q: '帳號安全', a: '密碼至少 12 個字元，包含數字、大小寫、符號其中三種。連續輸錯會暫時鎖定；閒置太久會自動登出（登出前會提醒）。不是你本人的登入紀錄，請立即改密碼並通知管理者。' },
]
export default function Help() {
  useCrumbs([{ label: '操作說明' }])
  const { can } = useSession()
  return (
    <>
      <div className="page-head"><div><h1>操作說明</h1><p className="desc">常見工作的做法。只會列出你的帳號用得到的功能。</p></div></div>
      <div className="card"><div className="card-b stack">
        {TOPICS.filter((t) => !t.perm || can(t.perm as never)).map((t) => (
          <details key={t.q} style={{ borderBottom: '1px solid var(--line)', paddingBottom: 12 }}>
            <summary style={{ cursor: 'pointer', fontWeight: 700, fontSize: 15, display: 'flex', gap: 8, alignItems: 'center' }}><BookOpen size={16} className="faint" />{t.q}</summary>
            <p style={{ marginTop: 8, color: 'var(--ink-2)', lineHeight: 1.8 }}>{t.a}</p>
          </details>
        ))}
      </div></div>
    </>
  )
}
