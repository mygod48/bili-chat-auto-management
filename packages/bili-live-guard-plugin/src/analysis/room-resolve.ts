import { biliId, isPositiveId, parseBiliJson } from 'bili-live-guard-typings'
import { attachHint } from './error-hint.ts'
import { logInfo } from '../dsh/redact.ts'

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/127.0.0.0 Safari/537.36'

function asRecord(value: unknown): Record<string, unknown> | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
  return value as Record<string, unknown>
}

function positive(value: unknown): string | null {
  const id = biliId(value)
  return isPositiveId(id) ? id : null
}

export async function anchorNameByUid(uid: string, fetchImpl: typeof fetch): Promise<string> {
  if (!isPositiveId(uid)) return ''
  try {
    const response = await fetchImpl(`https://api.bilibili.com/x/web-interface/card?mid=${uid}`, {
      headers: { 'user-agent': UA, referer: 'https://www.bilibili.com/' },
      signal: AbortSignal.timeout(4000),
    })
    if (!response.ok) return ''
    const body = asRecord(await response.json())
    const data = body ? asRecord(body.data) : null
    const card = data ? asRecord(data.card) : null
    return card && typeof card.name === 'string' ? card.name.slice(0, 64) : ''
  } catch {
    return ''
  }
}

export async function roomIdByUid(uid: string, fetchImpl: typeof fetch): Promise<string | null> {
  if (!isPositiveId(uid)) return null
  try {
    const response = await fetchImpl(`https://api.live.bilibili.com/room/v2/Room/room_id_by_uid?uid=${uid}`, {
      headers: { 'user-agent': UA },
      signal: AbortSignal.timeout(8000),
    })
    if (!response.ok) {
      logInfo(attachHint('room', `warn room lookup http=${response.status} uid=${uid}`))
      return null
    }
    const body = asRecord(parseBiliJson(await response.text()))
    if (!body || body.code !== 0) {
      logInfo(attachHint('room', `warn room lookup code=${String(body?.code ?? '-')} uid=${uid}`))
      return null
    }
    if (typeof body.data === 'number') return positive(body.data)
    const data = asRecord(body.data)
    return data ? positive(data.room_id) : null
  } catch {
    return null
  }
}

export async function fetchLiveKey(roomId: string, fetchImpl: typeof fetch): Promise<string> {
  if (!isPositiveId(roomId)) return 'room:0:unknown'
  const response = await fetchImpl(`https://api.live.bilibili.com/room/v1/Room/get_info?room_id=${roomId}`, {
    headers: { 'user-agent': UA },
    signal: AbortSignal.timeout(8000),
  })
  if (!response.ok) {
    logInfo(attachHint('room', `warn live key http=${response.status} room=${roomId}`))
    return `room:${roomId}:unknown`
  }
  const body = asRecord(parseBiliJson(await response.text()))
  const data = body ? asRecord(body.data) : null
  if (!data || body?.code !== 0) {
    logInfo(attachHint('room', `warn live key code=${String(body?.code ?? '-')} room=${roomId}`))
    return `room:${roomId}:unknown`
  }
  if (data.live_status === 1) {
    const liveTime = typeof data.live_time === 'number' || typeof data.live_time === 'string' ? String(data.live_time) : 'live'
    return `${roomId}:${liveTime}`
  }
  return `${roomId}:offline`
}
