import pino from 'pino'
import { config } from '../config'

export const logger = pino({
  level: config.isTest ? 'silent' : config.LOG_LEVEL,
  // 不把密碼、憑證寫進伺服器日誌
  redact: [
    'req.headers.cookie',
    'req.headers.authorization',
    'req.headers["x-csrf-token"]',
    '*.password',
    '*.current',
    '*.next',
  ],
  ...(config.isProd
    ? {}
    : { transport: { target: 'pino-pretty', options: { translateTime: 'SYS:HH:MM:ss', ignore: 'pid,hostname' } } }),
})
