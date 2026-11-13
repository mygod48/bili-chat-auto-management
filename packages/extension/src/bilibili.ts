import type { RoomInfo } from './types.ts'

export function roomInfoUrl(candidateId: number): string {
  return `https://api.live.bilibili.com/room/v1/Room/get_info?room_id=${candidateId}`
}

export function adminListUrl(loginUid: number): string {
  return `https://api.live.bilibili.com/xlive/app-ucenter/v1/roomAdmin/get_by_uid?uid=${loginUid}&page=1&page_size=200`
}

export type RoomInfoRead = { ok: true; room: RoomInfo } | { ok: false; error: string }

export type AdminListRead =
  | { ok: true; roomIds: number[]; complete: boolean }
  | { ok: false; error: string }

function asRecord(value: unknown): Record<string, unknown> | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
  return value as Record<string, unknown>
}

function apiMessage(body: Record<string, unknown>): string {
  const message = body.message ?? body.msg
  return typeof message === 'string' ? message : ''
}

function positiveInt(value: unknown): number | null {
  if (typeof value === 'number' && Number.isSafeInteger(value) && value > 0) return value
  if (typeof value === 'string' && /^\d+$/.test(value)) {
    const parsed = Number(value)
    if (Number.isSafeInteger(parsed) && parsed > 0) return parsed
  }
  return null
}

export function parseRoomInfo(payload: unknown): RoomInfoRead {
  const body = asRecord(payload)
  if (!body) return { ok: false, error: 'get_info 响应不是 JSON 对象' }
  if (body.code !== 0) {
    const detail = apiMessage(body)
    return { ok: false, error: `get_info 失败：${String(body.code)}${detail ? ` ${detail}` : ''}` }
  }
  const data = asRecord(body.data)
  if (!data) return { ok: false, error: 'get_info 响应缺少 data' }
  const roomId = positiveInt(data.room_id)
  const anchorUid = positiveInt(data.uid)
  const shortIdRaw = data.short_id
  const shortId =
    shortIdRaw === 0 || shortIdRaw === '0'
      ? 0
      : positiveInt(shortIdRaw)
  if (roomId === null || anchorUid === null || shortId === null) {
    return { ok: false, error: 'get_info 响应缺少真实 room_id、short_id 或主播 uid' }
  }
  return { ok: true, room: { roomId, shortId, anchorUid } }
}

function roomIdOf(item: Record<string, unknown>): number | null {
  return positiveInt(item.roomid) ?? positiveInt(item.room_id)
}

export function parseAdminList(payload: unknown): AdminListRead {
  const body = asRecord(payload)
  if (!body) return { ok: false, error: 'get_by_uid 响应不是 JSON 对象' }
  if (body.code !== 0) {
    const detail = apiMessage(body)
    return {
      ok: false,
      error: `房管列表失败：${String(body.code)}${detail ? ` ${detail}` : ''}`,
    }
  }
  const data = body.data
  let rows: unknown[] = []
  let total: number | null = null
  if (Array.isArray(data)) {
    rows = data
  } else {
    const record = asRecord(data)
    if (!record) return { ok: false, error: 'get_by_uid 响应缺少列表' }
    if (Array.isArray(record.data)) rows = record.data
    else if (Array.isArray(record.list)) rows = record.list
    else return { ok: false, error: 'get_by_uid 响应缺少列表' }
    const page = asRecord(record.page)
    if (page && typeof page.total_count === 'number') total = page.total_count
  }
  const roomIds: number[] = []
  for (const row of rows) {
    const record = asRecord(row)
    if (!record) continue
    const roomId = roomIdOf(record)
    if (roomId !== null) roomIds.push(roomId)
  }
  const complete = total === null || total <= rows.length
  return { ok: true, roomIds, complete }
}
