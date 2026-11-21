export const SYNC_PORTS = [7001, 7071] as const

export const SESSION_SYNC_PATH = '/api/v1/session/sync'

export interface SessionCookies {
  SESSDATA: string
  bili_jct: string
  DedeUserID: string
}

export type BiliId = string

const DIGITS = /^\d+$/

export function biliId(value: unknown): BiliId {
  if (typeof value === 'bigint') return value >= 0n ? value.toString() : ''
  if (typeof value === 'string') {
    const text = value.trim()
    if (!DIGITS.test(text)) return ''
    return text.replace(/^0+(?=\d)/, '')
  }
  if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) return String(value)
  return ''
}

export function isPositiveId(value: unknown): boolean {
  const id = typeof value === 'string' ? value : biliId(value)
  return /^[1-9]\d*$/.test(id)
}

export function parseBiliJson(text: string): unknown {
  return JSON.parse(text.replace(/([:\[,]\s*)(-?\d{16,})(?=\s*[,}\]])/g, '$1"$2"'))
}

export interface SyncPayload {
  cookies: SessionCookies
  room_id: BiliId
  anchor_uid: BiliId
  login_uid: BiliId
  source: string
  ts: number
}
