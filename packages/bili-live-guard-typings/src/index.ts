export const SYNC_PORTS = [7001, 7071] as const

export const SESSION_SYNC_PATH = '/api/v1/session/sync'

export interface SessionCookies {
  SESSDATA: string
  bili_jct: string
  DedeUserID: string
}

export interface SyncPayload {
  cookies: SessionCookies
  room_id: number
  anchor_uid: number
  login_uid: number
  source: string
  ts: number
}
