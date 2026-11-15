import type { BanClass } from './governance.ts'

export const BAN_URL = 'https://api.live.bilibili.com/xlive/web-ucenter/v1/banned/AddSilentUser'
export const UNBAN_URL = 'https://api.live.bilibili.com/xlive/web-ucenter/v1/banned/DelSilentUser'

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/127.0.0.0 Safari/537.36'

export function classifyBanResponse(code: number, message: string): BanClass {
  if (code === 0) return 'ok'
  const text = message.toLowerCase()
  if (code === -101 || text.includes('未登录') || text.includes('login')) return 'login'
  if (code === -111 || text.includes('csrf')) return 'csrf'
  if (code === 17002 || text.includes('权限') || text.includes('房管')) return 'permission'
  if (
    text.includes('已经') ||
    text.includes('已禁言') ||
    text.includes('不存在') ||
    text.includes('无效') ||
    text.includes('不能禁言自己')
  ) {
    return 'ignored'
  }
  if (
    code === -509 ||
    text.includes('频繁') ||
    text.includes('稍后') ||
    text.includes('风控') ||
    text.includes('太快')
  ) {
    return 'rate'
  }
  return 'unknown'
}

export type BanDuration =
  | { kind: 'session' }
  | { kind: 'hours'; hours: number; roundedFromMinutes?: number }
  | { kind: 'permanent' }

export function silentFields(duration: BanDuration = { kind: 'session' }): { type: string; hour: string } {
  if (duration.kind === 'permanent') return { type: '0', hour: '-1' }
  if (duration.kind === 'hours') return { type: '1', hour: String(Math.min(720, Math.max(1, Math.floor(duration.hours)))) }
  return { type: '2', hour: '0' }
}

export function durationLabel(duration: BanDuration): string {
  if (duration.kind === 'permanent') return '永久'
  if (duration.kind === 'hours') {
    const base = `${duration.hours} 小时`
    return duration.roundedFromMinutes === undefined ? base : `${base}（${duration.roundedFromMinutes} 分钟按小时进位）`
  }
  return '本场'
}

export function durationFromHours(value: unknown): BanDuration {
  const parsed = typeof value === 'number' ? value : Number.NaN
  if (!Number.isFinite(parsed)) return { kind: 'session' }
  if (parsed < 0) return { kind: 'permanent' }
  if (parsed === 0) return { kind: 'session' }
  return { kind: 'hours', hours: Math.min(720, Math.floor(parsed)) }
}

export interface BanCall {
  kind: BanClass | 'failed'
  code: number | null
  message: string
}

function apiText(record: Record<string, unknown> | null): string {
  if (typeof record?.message === 'string' && record.message.trim() !== '') return record.message
  if (typeof record?.msg === 'string') return record.msg
  return ''
}

function readBanPayload(payload: unknown): BanCall {
  const record = typeof payload === 'object' && payload !== null ? (payload as Record<string, unknown>) : null
  const code = record && typeof record.code === 'number' ? record.code : null
  if (code === null) return { kind: 'failed', code: null, message: '' }
  const message = apiText(record)
  return { kind: classifyBanResponse(code, message), code, message }
}

export function describeModeration(op: 'ban' | 'unban', uid: number, result: BanCall): { ok: boolean; message: string } {
  const verb = op === 'ban' ? '禁言' : '解禁'
  const code = result.code === null ? '' : ` (${result.code})`
  const text = result.message.replace(/SESSDATA|bili_jct|\btoken\b/gi, '[redacted]').replace(/\s+/g, ' ').trim()
  const useful = text !== '' && text !== '0' && text.toLowerCase() !== 'ok'
  const self = text.includes('不能禁言自己')
  const label = result.kind !== 'ok' && useful ? text.slice(0, 120) : result.kind
  return {
    ok: (result.kind === 'ok' || result.kind === 'ignored') && !self,
    message: `${verb} ${uid}：${label}${code}`,
  }
}

export async function sendBan(input: {
  fetchImpl: typeof fetch
  roomId: number
  uid: number
  text: string
  csrf: string
  cookieHeader: string
  duration?: BanDuration
}): Promise<BanCall> {
  const span = silentFields(input.duration)
  const body = new URLSearchParams({
    room_id: String(input.roomId),
    tuid: String(input.uid),
    msg: input.text.slice(0, 40),
    mobile_app: 'web',
    type: span.type,
    hour: span.hour,
    csrf: input.csrf,
    csrf_token: input.csrf,
  })
  let response: Response
  try {
    response = await input.fetchImpl(BAN_URL, {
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
    return { kind: 'failed', code: null, message: '' }
  }
  let payload: unknown
  try {
    payload = await response.json()
  } catch {
    return { kind: 'failed', code: null, message: '' }
  }
  return readBanPayload(payload)
}

export async function sendUnban(input: {
  fetchImpl: typeof fetch
  roomId: number
  uid: number
  csrf: string
  cookieHeader: string
}): Promise<BanCall> {
  const body = new URLSearchParams({
    room_id: String(input.roomId),
    tuid: String(input.uid),
    csrf: input.csrf,
    csrf_token: input.csrf,
  })
  let response: Response
  try {
    response = await input.fetchImpl(UNBAN_URL, {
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
    return { kind: 'failed', code: null, message: '' }
  }
  let payload: unknown
  try {
    payload = await response.json()
  } catch {
    return { kind: 'failed', code: null, message: '' }
  }
  return readBanPayload(payload)
}
