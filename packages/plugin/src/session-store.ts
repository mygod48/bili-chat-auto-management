import { chmodSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import type { SyncPayload } from './sync-handler.ts'

export interface AccountSlot {
  loginUid: number
  roomId: number
  anchorUid: number
  cookies: { SESSDATA: string; bili_jct: string; DedeUserID: string }
}

export interface SessionFile {
  execution: AccountSlot | null
  pending: AccountSlot | null
}

function empty(): SessionFile {
  return { execution: null, pending: null }
}

function readSlot(value: unknown): AccountSlot | null {
  if (typeof value !== 'object' || value === null) return null
  const record = value as Record<string, unknown>
  const cookies = record.cookies
  if (typeof cookies !== 'object' || cookies === null) return null
  const jar = cookies as Record<string, unknown>
  if (typeof jar.bili_jct !== 'string' || jar.bili_jct === '') return null
  if (typeof record.loginUid !== 'number' || typeof record.roomId !== 'number') return null
  return {
    loginUid: record.loginUid,
    roomId: record.roomId,
    anchorUid: typeof record.anchorUid === 'number' ? record.anchorUid : 0,
    cookies: {
      SESSDATA: typeof jar.SESSDATA === 'string' ? jar.SESSDATA : '',
      bili_jct: jar.bili_jct,
      DedeUserID: typeof jar.DedeUserID === 'string' ? jar.DedeUserID : '',
    },
  }
}

export function cookieHeader(slot: AccountSlot): string {
  return `SESSDATA=${slot.cookies.SESSDATA}; bili_jct=${slot.cookies.bili_jct}; DedeUserID=${slot.cookies.DedeUserID}`
}

export class SessionStore {
  constructor(privateFile: string) {
    this.file = privateFile
  }

  private file: string

  load(): SessionFile {
    try {
      const parsed = JSON.parse(readFileSync(this.file, 'utf8')) as unknown
      if (typeof parsed !== 'object' || parsed === null) return empty()
      const record = parsed as Record<string, unknown>
      return {
        execution: readSlot(record.execution),
        pending: readSlot(record.pending),
      }
    } catch {
      return empty()
    }
  }

  save(next: SessionFile): void {
    mkdirSync(path.dirname(this.file), { recursive: true })
    const tmp = `${this.file}.tmp`
    writeFileSync(tmp, JSON.stringify(next), { mode: 0o600 })
    try {
      chmodSync(tmp, 0o600)
    } catch {
      /* windows may ignore the mode */
    }
    renameSync(tmp, this.file)
    try {
      chmodSync(this.file, 0o600)
    } catch {
      /* windows may ignore the mode */
    }
  }

  applySync(payload: SyncPayload): { pendingSwitch: boolean } {
    const slot: AccountSlot = {
      loginUid: payload.login_uid,
      roomId: payload.room_id,
      anchorUid: payload.anchor_uid,
      cookies: {
        SESSDATA: payload.cookies.SESSDATA,
        bili_jct: payload.cookies.bili_jct,
        DedeUserID: payload.cookies.DedeUserID,
      },
    }
    const current = this.load()
    if (!current.execution || current.execution.loginUid === slot.loginUid) {
      current.execution = slot
      this.save(current)
      return { pendingSwitch: false }
    }
    current.pending = slot
    this.save(current)
    return { pendingSwitch: true }
  }

  confirmPending(): boolean {
    const current = this.load()
    if (!current.pending) return false
    current.execution = current.pending
    current.pending = null
    this.save(current)
    return true
  }
}
