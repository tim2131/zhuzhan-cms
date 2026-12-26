import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { wakeUp } from './lib/api'
import './styles/palette.css'
import './styles/tokens.css'
import './styles/panel.css'
import App from './App'

// 一進網站就先叫醒 API（免費主機可能在休眠），不等結果
wakeUp()
createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>)
