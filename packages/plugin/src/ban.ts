import type { BanClass } from './governance.ts'

export const BAN_URL = 'https://api.live.bilibili.com/xlive/web-ucenter/v1/banned/AddSilentUser'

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
    text.includes('无效')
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

export interface BanCall {
  kind: BanClass | 'failed'
  code: number | null
}

export async function sendBan(input: {
  fetchImpl: typeof fetch
  roomId: number
  uid: number
  text: string
  csrf: string
  cookieHeader: string
}): Promise<BanCall> {
  const body = new URLSearchParams({
    room_id: String(input.roomId),
    tuid: String(input.uid),
    msg: input.text.slice(0, 40),
    mobile_app: 'web',
    hour: '0',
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
    return { kind: 'failed', code: null }
  }
  let payload: unknown
  try {
    payload = await response.json()
  } catch {
    return { kind: 'failed', code: null }
  }
  const record = typeof payload === 'object' && payload !== null ? (payload as Record<string, unknown>) : null
  const code = record && typeof record.code === 'number' ? record.code : null
  if (code === null) return { kind: 'failed', code: null }
  const message = typeof record?.message === 'string' ? record.message : ''
  return { kind: classifyBanResponse(code, message), code }
}
