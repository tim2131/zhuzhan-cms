import type { CookieOptions } from 'express'
import { config } from '../config'

export const COOKIE = { sandbox: 'zz_sbx', session: 'zz_sid', csrf: 'zz_csrf', otp: 'zz_otp' } as const

const base = (): CookieOptions => ({ sameSite: 'lax', secure: config.cookieSecure, path: '/' })
/** 只給伺服器讀的 cookie（JS 讀不到，防 XSS 竊取） */
export const httpOnly = (maxAgeMs: number): CookieOptions => ({ ...base(), httpOnly: true, maxAge: maxAgeMs })
/** CSRF token 需讓前端 JS 讀取後放進標頭 */
export const readable = (maxAgeMs: number): CookieOptions => ({ ...base(), httpOnly: false, maxAge: maxAgeMs })
