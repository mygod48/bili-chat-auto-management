export const SILENT_LIST_URL = 'https://api.live.bilibili.com/xlive/web-ucenter/v1/banned/GetSilentUserList'
export const ROOM_PAGE_SIZE = 10
export const SCAN_PAGE_SIZE = 20

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/127.0.0.0 Safari/537.36'

export interface RoomBan {
  uid: number
  uname: string
  operatorUid: number
  operatorName: string
  at: string
  recordId: number
  text: string
  kind: 'direct' | 'danmaku'
  role: string
  complete: boolean
}

export interface SilentPage {
  ok: boolean
  message: string
  rows: RoomBan[]
  total: number
  totalPage: number
  page: number
}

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

function roleOf(level: unknown, operator: unknown): string {
  if (level === 0 || operator === 2) return '主播'
  if (level === 1 || operator === 1) return '房管'
  return ''
}

export function parseSilentUser(value: unknown): RoomBan | null {
  const record = asRecord(value)
  if (!record) return null
  const uid = positive(record.tuid)
  if (uid === null) return null
  const text = typeof record.msg === 'string' ? record.msg.slice(0, 200) : ''
  return {
    uid,
    uname: typeof record.tname === 'string' ? record.tname.slice(0, 64) : '',
    operatorUid: positive(record.uid) ?? 0,
    operatorName: typeof record.name === 'string' ? record.name.slice(0, 64) : '',
    at: typeof record.ctime === 'string' ? record.ctime.slice(0, 32) : '',
    recordId: positive(record.id) ?? 0,
    text,
    kind: text.trim() === '' ? 'direct' : 'danmaku',
    role: roleOf(record.admin_level, null),
    complete: true,
  }
}

export function parseRoomBlock(payload: unknown): RoomBan | null {
  const root = asRecord(payload)
  if (!root) return null
  const data = asRecord(root.data) ?? root
  const uid = positive(data.uid) ?? positive(root.uid)
  if (uid === null) return null
  const uname = typeof data.uname === 'string' ? data.uname : typeof root.uname === 'string' ? root.uname : ''
  const text = typeof data.msg === 'string' ? data.msg.slice(0, 200) : ''
  return {
    uid,
    uname: uname.slice(0, 64),
    operatorUid: positive(data.operator) ?? 0,
    operatorName: typeof data.operator_name === 'string' ? data.operator_name.slice(0, 64) : '',
    at: '',
    recordId: 0,
    text,
    kind: text.trim() === '' ? 'direct' : 'danmaku',
    role: roleOf(data.admin_level, data.operator),
    complete: uname.trim() !== '',
  }
}

export function matchesBan(row: RoomBan, query: string): boolean {
  const needle = query.trim().toLowerCase()
  if (needle === '') return true
  const haystack = [row.uname, String(row.uid), row.operatorName, row.text, row.kind === 'danmaku' ? '弹幕禁言' : '直接禁言']
  return haystack.some((part) => part.toLowerCase().includes(needle))
}

export async function fetchSilentPage(input: {
  fetchImpl: typeof fetch
  roomId: number
  page: number
  pageSize: number
  csrf: string
  cookieHeader: string
}): Promise<SilentPage> {
  const page = Math.max(1, Math.floor(input.page))
  const pageSize = input.pageSize === SCAN_PAGE_SIZE ? SCAN_PAGE_SIZE : ROOM_PAGE_SIZE
  const body = new URLSearchParams({
    room_id: String(input.roomId),
    pn: String(page),
    ps: String(pageSize),
    csrf: input.csrf,
    csrf_token: input.csrf,
  })
  let response: Response
  try {
    response = await input.fetchImpl(SILENT_LIST_URL, {
      method: 'POST',
      headers: {
        'content-type': 'application/x-www-form-urlencoded',
        cookie: input.cookieHeader,
        'user-agent': UA,
        referer: 'https://live.bilibili.com/',
      },
      body,
      signal: AbortSignal.timeout(8000),
    })
  } catch {
    return { ok: false, message: '禁言列表没有连上', rows: [], total: 0, totalPage: 0, page }
  }
  let payload: unknown
  try {
    payload = await response.json()
  } catch {
    return { ok: false, message: '禁言列表不是 JSON', rows: [], total: 0, totalPage: 0, page }
  }
  const record = asRecord(payload)
  const code = record && typeof record.code === 'number' ? record.code : null
  if (code !== 0) {
    const message = typeof record?.message === 'string' && record.message !== '' ? record.message : '禁言列表请求失败'
    return { ok: false, message: message.slice(0, 120), rows: [], total: 0, totalPage: 0, page }
  }
  const data = asRecord(record?.data)
  const rawRows = Array.isArray(data?.data) ? data.data : []
  const rows = rawRows.map((item) => parseSilentUser(item)).filter((item): item is RoomBan => item !== null)
  const total = typeof data?.total === 'number' ? data.total : rows.length
  const totalPage = typeof data?.total_page === 'number' ? data.total_page : Math.max(1, Math.ceil(total / pageSize))
  return { ok: true, message: '', rows, total, totalPage, page }
}
