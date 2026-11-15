import { KeepLiveWS } from 'tiny-bilibili-ws'
import { parseDanmu } from './danmu.ts'
import { shouldFlush, type IncomingDanmu } from './filter.ts'
import { cookieHeader, type AccountSlot } from '../analysis/session-store.ts'

export const HEARTBEAT_MS = 30_000
export const SILENCE_MS = 90_000
export const STABLE_MS = 5 * 60 * 1000
export const FAILURE_RETRY_MS = 3_000
export const LIVE_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'

export function liveRequestHeaders(cookie: string): Record<string, string> {
  return {
    Cookie: cookie,
    'User-Agent': LIVE_USER_AGENT,
    Referer: 'https://live.bilibili.com/',
  }
}

export function appendCapped<T>(items: T[], item: T, limit: number): void {
  items.push(item)
  if (items.length > limit) items.splice(0, items.length - limit)
}

export function collectorLabel(status: string): string {
  if (status === 'connected') return '已连接'
  if (status === 'reconnecting') return '重新连接中'
  if (status === 'failed') return '连接失败'
  return '未连接'
}

export interface LiveTarget {
  roomId: number
  slot: AccountSlot
}

export interface LiveSocket {
  close(): void
  onDanmu(handler: (payload: unknown) => void): void
  onHeartbeat(handler: () => void): void
  onClose(handler: () => void): void
  onLive(handler: () => void): void
  onRoomBlock?(handler: (payload: unknown) => void): void
  heartbeat(): void
}

export function backoffMs(attempt: number, random01: number): number {
  const step = Math.min(6, Math.max(0, attempt))
  const base = Math.min(60_000, 1000 * 2 ** step)
  const jitter = Math.floor(Math.min(1, Math.max(0, random01)) * 251)
  return base + jitter
}

export function shouldReconnect(nowMs: number, lastReplyMs: number, lastDanmuMs: number): boolean {
  void lastDanmuMs
  return nowMs - lastReplyMs >= SILENCE_MS
}

export function openLiveSocket(target: LiveTarget): LiveSocket {
  const live = new KeepLiveWS(target.roomId, {
    keepalive: false,
    heartbeatTime: 24 * 60 * 60 * 1000,
    uid: target.slot.loginUid,
    headers: liveRequestHeaders(cookieHeader(target.slot)),
  })
  return {
    close: () => {
      live.close()
    },
    onDanmu: (handler) => {
      live.on('DANMU_MSG', (payload) => handler(payload))
    },
    onHeartbeat: (handler) => {
      live.on('heartbeat', () => handler())
    },
    onClose: (handler) => {
      live.on('close', () => handler())
    },
    onLive: (handler) => {
      live.on('live', () => handler())
    },
    onRoomBlock: (handler) => {
      live.on('ROOM_BLOCK_MSG', (payload: unknown) => handler(payload))
    },
    heartbeat: () => {
      live.heartbeat()
    },
  }
}

export async function runCollector(input: {
  signal: AbortSignal
  target: () => LiveTarget | null
  port: () => number | null
  post: (messages: IncomingDanmu[], target: LiveTarget) => Promise<boolean>
  connect?: (target: LiveTarget) => LiveSocket
  enabled?: () => boolean
  sleep?: (ms: number, signal: AbortSignal) => Promise<void>
  now?: () => number
  random?: () => number
  onStatus?: (status: string) => void
  onLog?: (line: string) => void
  onDanmu?: (message: IncomingDanmu) => void
  onRoomBlock?: (payload: unknown) => void
  onDrop?: () => void
}): Promise<void> {
  const connect = input.connect ?? openLiveSocket
  const now = input.now ?? Date.now
  const sleep =
    input.sleep ??
    ((ms: number, signal: AbortSignal) =>
      new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, ms)
        signal.addEventListener(
          'abort',
          () => {
            clearTimeout(timer)
            resolve()
          },
          { once: true },
        )
      }))
  const enabled = input.enabled ?? (() => true)
  input.onStatus?.('idle')
  while (!input.signal.aborted) {
    if (!enabled()) {
      input.onStatus?.('idle')
      await sleep(300, input.signal)
      continue
    }
    const port = input.port()
    if (port === null) {
      await sleep(300, input.signal)
      continue
    }
    const target = input.target()
    if (!target) {
      input.onStatus?.('failed')
      input.onLog?.('没有房间或登录态，3 秒后重试')
      await sleep(FAILURE_RETRY_MS, input.signal)
      continue
    }
    const started = now()
    let lastReply = started
    let lastDanmu = started
    let lastFlush = started
    let closed = false
    let live = false
    let userStop = false
    const buffer: IncomingDanmu[] = []
    let socket: LiveSocket | null = null
    let beat: ReturnType<typeof setInterval> | null = null
    input.onStatus?.('reconnecting')
    try {
      socket = connect(target)
      beat = setInterval(() => {
        try {
          socket?.heartbeat()
        } catch {
          /* isolated */
        }
      }, HEARTBEAT_MS)
      socket.onHeartbeat(() => {
        lastReply = now()
      })
      socket.onClose(() => {
        closed = true
      })
      socket.onLive(() => {
        live = true
        lastReply = now()
        input.onStatus?.('connected')
      })
      socket.onRoomBlock?.((payload) => {
        try {
          input.onRoomBlock?.(payload)
        } catch {
          /* isolated */
        }
      })
      socket.onDanmu((payload) => {
        try {
          const parsed = parseDanmu(payload, now())
          if (!parsed) {
            input.onDrop?.()
            return
          }
          lastDanmu = now()
          input.onDanmu?.(parsed)
          buffer.push(parsed)
        } catch {
          /* isolated */
        }
      })
      while (!input.signal.aborted && !closed) {
        if (!enabled()) {
          userStop = true
          break
        }
        if (shouldReconnect(now(), lastReply, lastDanmu)) break
        const next = input.target()
        if (!next || next.roomId !== target.roomId || next.slot.cookies.bili_jct !== target.slot.cookies.bili_jct) break
        if (shouldFlush(buffer.length, now() - lastFlush)) {
          const batch = buffer.splice(0, 40)
          const posted = await input.post(batch, target)
          if (!posted) buffer.unshift(...batch)
          lastFlush = now()
        }
        await sleep(500, input.signal)
      }
    } catch (error) {
      input.onLog?.(error instanceof Error ? error.message : '连接失败')
    } finally {
      if (beat) clearInterval(beat)
      try {
        socket?.close()
      } catch {
        /* isolated */
      }
      if (buffer.length > 0 && !input.signal.aborted) {
        const rest = buffer.splice(0, 40)
        const posted = await input.post(rest, target).catch(() => false)
        if (!posted) buffer.unshift(...rest)
      }
    }
    if (input.signal.aborted) break
    if (userStop || !enabled()) {
      input.onStatus?.('idle')
      continue
    }
    input.onStatus?.(live ? 'reconnecting' : 'failed')
    if (!live) input.onLog?.('连接失败，3 秒后重试')
    await sleep(FAILURE_RETRY_MS, input.signal)
  }
  input.onStatus?.('stopped')
}
