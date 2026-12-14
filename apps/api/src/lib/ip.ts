import { isIP } from 'node:net'
import type { Request } from 'express'
import { config } from '../config'

/** 日誌只保留遮罩後的 IP（IPv4 留前三段、IPv6 留前四段），兼顧稽核與個資 */
export function maskIp(ip: string | undefined) {
  if (!ip) return '—'
  const v4 = ip.replace(/^::ffff:/, '')
  if (/^\d+\.\d+\.\d+\.\d+$/.test(v4)) return v4.replace(/\.\d+$/, '.x')
  const parts = ip.split(':')
  return parts.length > 4 ? parts.slice(0, 4).join(':') + ':…' : ip
}

/** 訪客真實 IP：優先用設定的 CDN 標頭，否則交給 Express 依 TRUST_PROXY 判斷 */
export function clientIp(req: Request) {
  for (const h of config.clientIpHeaders) {
    const v = req.get(h)?.trim()
    if (v && isIP(v)) return v
  }
  return req.ip ?? req.socket.remoteAddress ?? ''
}
