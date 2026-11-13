import { SYNC_DEADLINE_MS, SYNC_PORTS, type SessionCookies, type SyncState } from './types.ts'

export interface SyncPayload {
  cookies: SessionCookies
  room_id: number
  anchor_uid: number
  login_uid: number
  source: 'extension'
  ts: number
}

export function syncUrl(port: number): string {
  return `http://127.0.0.1:${port}/api/v1/session/sync`
}

export function buildSyncPayload(input: {
  cookies: SessionCookies
  roomId: number
  anchorUid: number
  loginUid: number
  now: number
}): SyncPayload {
  return {
    cookies: input.cookies,
    room_id: input.roomId,
    anchor_uid: input.anchorUid,
    login_uid: input.loginUid,
    source: 'extension',
    ts: input.now / 1000,
  }
}

export interface SyncResult {
  state: 'ok' | 'error' | 'skipped'
  port: number | null
  error: string | null
  reason: SyncState['reason']
  at: number
}

export function syncNotice(input: { sync: SyncState; copied: boolean }): string | null {
  if (input.sync.reason === 'timeout') return 'DSH服务没有响应'
  if (input.sync.state === 'ok' && input.copied) return '已经同步，插件 token 已复制到剪贴板'
  if (input.sync.state === 'ok') return '已经同步，但插件 token 未能复制到剪贴板'
  return null
}

function readError(status: number, text: string): string {
  const label = `HTTP ${status}`
  const trimmed = text.trim()
  if (trimmed === '' || trimmed.length > 180 || trimmed.startsWith('<')) return label
  return `${label} ${trimmed}`
}

function isTimeout(error: unknown, deadline: AbortSignal): boolean {
  if (deadline.aborted) return true
  return error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError')
}

export async function postSessionSync(input: {
  payload: SyncPayload
  token: string
  now: number
  fetchImpl: typeof fetch
  timeoutMs?: number
}): Promise<SyncResult> {
  const token = input.token.trim()
  if (token === '') {
    return {
      state: 'skipped',
      port: null,
      error: '没有从 Cookie 读到 bili_jct，无法作为插件 token',
      reason: 'missing-token',
      at: input.now,
    }
  }
  const deadline = AbortSignal.timeout(input.timeoutMs ?? SYNC_DEADLINE_MS)
  const errors: string[] = []
  for (const port of SYNC_PORTS) {
    if (deadline.aborted) {
      return { state: 'error', port: null, error: 'DSH服务没有响应', reason: 'timeout', at: input.now }
    }
    try {
      const response = await input.fetchImpl(syncUrl(port), {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'X-Plugin-Token': token,
        },
        body: JSON.stringify(input.payload),
        signal: deadline,
      })
      const text = await response.text()
      let body: unknown = null
      try {
        body = JSON.parse(text)
      } catch {
        body = null
      }
      const accepted =
        response.ok &&
        typeof body === 'object' &&
        body !== null &&
        (body as { ok?: unknown }).ok === true
      if (accepted) return { state: 'ok', port, error: null, reason: null, at: input.now }
      errors.push(`${port} ${readError(response.status, text)}`)
    } catch (error) {
      if (isTimeout(error, deadline)) {
        return { state: 'error', port: null, error: 'DSH服务没有响应', reason: 'timeout', at: input.now }
      }
      const message = error instanceof Error ? error.message : '网络错误'
      errors.push(`${port} 无法连接（${message}）`)
    }
  }
  const onlyUnreachable = errors.length > 0 && errors.every((item) => item.includes('无法连接'))
  if (onlyUnreachable) {
    return { state: 'error', port: null, error: 'DSH服务没有响应', reason: 'timeout', at: input.now }
  }
  return {
    state: 'error',
    port: null,
    error: errors.join('；'),
    reason: 'rejected',
    at: input.now,
  }
}
