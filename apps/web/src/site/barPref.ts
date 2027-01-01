// 登入後看網站，要不要在最上面顯示工具列（在後台右上角的帳號選單開關，記在這台裝置）
const KEY = 'zz:bar'
export const barOn = () => { try { return localStorage.getItem(KEY) !== '0' } catch { return true } }
export const setBarOn = (on: boolean) => { try { localStorage.setItem(KEY, on ? '1' : '0') } catch { /* 略過 */ } }
