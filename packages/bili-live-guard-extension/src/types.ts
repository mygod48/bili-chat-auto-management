export const TOKEN_STORAGE_KEY = 'pluginToken'
export const STATUS_STORAGE_KEY = 'guardStatus'
export const CACHE_STORAGE_KEY = 'permissionCache'

export const PERMISSION_CACHE_MS = 60_000
export const TAB_DEBOUNCE_MS = 800
export const COOKIE_THROTTLE_MS = 2_000
export { SESSION_SYNC_PATH, SYNC_PORTS, type SessionCookies, type SyncPayload } from 'bili-live-guard-typings'

export const SYNC_DEADLINE_MS = 3_000

export type Role = 'anchor' | 'admin' | 'none'

export interface RoomInfo {
  roomId: string
  shortId: string
  anchorUid: string
}

export interface CacheEntry {
  key: string
  at: number
  loginUid: string
  candidateId: string
  room: RoomInfo
  adminRoomIds: string[]
  adminComplete: boolean
}

export interface SyncState {
  state: 'idle' | 'ok' | 'error' | 'skipped'
  port: number | null
  error: string | null
  reason: 'timeout' | 'rejected' | 'missing-token' | null
  at: number | null
}

export interface GuardStatus {
  phase: 'idle' | 'ready' | 'error'
  pageUrl: string | null
  candidateId: string | null
  roomId: string | null
  shortId: string | null
  anchorUid: string | null
  loginUid: string | null
  role: Role | null
  basis: string | null
  error: string | null
  checkedAt: number | null
  sync: SyncState
}

export type ExtensionMessage =
  | { type: 'get-status' }
  | { type: 'sync-now' }

export function emptyStatus(): GuardStatus {
  return {
    phase: 'idle',
    pageUrl: null,
    candidateId: null,
    roomId: null,
    shortId: null,
    anchorUid: null,
    loginUid: null,
    role: null,
    basis: null,
    error: null,
    checkedAt: null,
    sync: { state: 'idle', port: null, error: null, reason: null, at: null },
  }
}
