export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
    public code = 'ERROR',
    public details?: unknown,
  ) {
    super(message)
  }
}

export const badRequest = (msg: string, details?: unknown) => new HttpError(400, msg, 'BAD_REQUEST', details)
export const unauthorized = (msg = '請先登入') => new HttpError(401, msg, 'UNAUTHORIZED')
export const forbidden = (msg = '沒有權限執行此操作') => new HttpError(403, msg, 'FORBIDDEN')
export const notFound = (msg = '找不到資料') => new HttpError(404, msg, 'NOT_FOUND')
export const conflict = (msg: string, details?: unknown) => new HttpError(409, msg, 'CONFLICT', details)
