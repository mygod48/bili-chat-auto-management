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

export function navMatches(payload: unknown, loginUid: number): boolean {
  const body = asRecord(payload)
  if (!body || body.code !== 0) return false
  const data = asRecord(body.data)
  if (!data || data.isLogin !== true) return false
  return positive(data.mid) === loginUid
}

export function adminCoversRoom(payload: unknown, roomId: number): boolean {
  const body = asRecord(payload)
  if (!body || body.code !== 0) return false
  const data = body.data
  let rows: unknown[] = []
  if (Array.isArray(data)) rows = data
  else {
    const record = asRecord(data)
    if (!record) return false
    if (Array.isArray(record.data)) rows = record.data
    else if (Array.isArray(record.list)) rows = record.list
    else return false
  }
  return rows.some((row) => {
    const record = asRecord(row)
    if (!record) return false
    return positive(record.roomid) === roomId || positive(record.room_id) === roomId
  })
}

async function getJson(fetchImpl: typeof fetch, url: string, cookieHeader: string): Promise<unknown> {
  const response = await fetchImpl(url, {
    headers: { cookie: cookieHeader, 'user-agent': UA, referer: 'https://live.bilibili.com/' },
    signal: AbortSignal.timeout(8000),
  })
  if (!response.ok) throw new Error(`HTTP ${response.status}`)
  return response.json()
}

export async function runSelfCheck(input: {
  fetchImpl: typeof fetch
  cookieHeader: string
  loginUid: number
  anchorUid: number
  roomId: number
}): Promise<boolean> {
  try {
    const nav = await getJson(input.fetchImpl, 'https://api.bilibili.com/x/web-interface/nav', input.cookieHeader)
    if (!navMatches(nav, input.loginUid)) return false
    if (input.anchorUid > 0 && input.loginUid === input.anchorUid) return true
    const admin = await getJson(
      input.fetchImpl,
      `https://api.live.bilibili.com/xlive/app-ucenter/v1/roomAdmin/get_by_uid?uid=${input.loginUid}&page=1&page_size=200`,
      input.cookieHeader,
    )
    return adminCoversRoom(admin, input.roomId)
  } catch {
    return false
  }
}
