import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { wakeUp } from './lib/api'
import { prime, returning } from './lib/prime'
import './styles/palette.css'
import './styles/tokens.css'
import './styles/panel.css'
import './panel/sites/site-menu.css'
import App from './App'

// 一進網站就先叫醒 API（免費主機可能在休眠），不等結果
wakeUp()
// 以前來過的訪客：站台與頁面內容和登入狀態同時要
if (returning()) prime()
createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>)
