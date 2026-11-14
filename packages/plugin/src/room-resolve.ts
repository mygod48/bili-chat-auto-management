const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/127.0.0.0 Safari/537.36'

function asRecord(value: unknown): Record<string, unknown> | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
  return value as Record<string, unknown>
}

function positive(value: unknown): number | null {
  if (typeof value === 'number' && Number.isSafeInteger(value) && value > 0) return value
  if (typeof value === 'string' && /^\d+$/.test(value)) {
    const parsed = Number(value)
    if (Number.isSafeInteger(parsed) && parsed > 0) return parsed
  }
  return null
}

export async function roomIdByUid(uid: number, fetchImpl: typeof fetch): Promise<number | null> {
  if (uid <= 0) return null
  try {
    const response = await fetchImpl(`https://api.live.bilibili.com/room/v2/Room/room_id_by_uid?uid=${uid}`, {
      headers: { 'user-agent': UA },
      signal: AbortSignal.timeout(8000),
    })
    if (!response.ok) return null
    const body = asRecord(await response.json())
    if (!body || body.code !== 0) return null
    if (typeof body.data === 'number') return positive(body.data)
    const data = asRecord(body.data)
    return data ? positive(data.room_id) : null
  } catch {
    return null
  }
}

export async function fetchLiveKey(roomId: number, fetchImpl: typeof fetch): Promise<string> {
  const response = await fetchImpl(`https://api.live.bilibili.com/room/v1/Room/get_info?room_id=${roomId}`, {
    headers: { 'user-agent': UA },
    signal: AbortSignal.timeout(8000),
  })
  if (!response.ok) return `room:${roomId}:unknown`
  const body = asRecord(await response.json())
  const data = body ? asRecord(body.data) : null
  if (!data || body?.code !== 0) return `room:${roomId}:unknown`
  if (data.live_status === 1) {
    const liveTime = typeof data.live_time === 'number' || typeof data.live_time === 'string' ? String(data.live_time) : 'live'
    return `${roomId}:${liveTime}`
  }
  return `${roomId}:offline`
}
