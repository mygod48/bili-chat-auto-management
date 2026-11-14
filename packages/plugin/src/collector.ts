import { KeepLiveWS } from 'tiny-bilibili-ws'
import { parseDanmu } from './danmu.ts'
import { shouldFlush, type IncomingDanmu } from './filter.ts'
import { cookieHeader, type AccountSlot } from './session-store.ts'

export const HEARTBEAT_MS = 30_000
export const SILENCE_MS = 90_000
export const STABLE_MS = 5 * 60 * 1000

export interface LiveTarget {
  roomId: number
  slot: AccountSlot
}

export interface LiveSocket {
  close(): void
  onDanmu(handler: (payload: unknown) => void): void
  onHeartbeat(handler: () => void): void
  onClose(handler: () => void): void
  heartbeat(): void
}

export function backoffMs(attempt: number, random01: number): number {
  const step = Math.min(6, Math.max(0, attempt))
  const base = Math.min(60_000, 1000 * 2 ** step)
  const jitter = Math.floor(Math.min(1, Math.max(0, random01)) * 251)
  return base + jitter
}

export function shouldReconnect(nowMs: number, lastReplyMs: number, lastDanmuMs: number): boolean {
  return nowMs - lastReplyMs >= SILENCE_MS || nowMs - lastDanmuMs >= SILENCE_MS
}

export function openLiveSocket(target: LiveTarget): LiveSocket {
  const live = new KeepLiveWS(target.roomId, {
    keepalive: false,
    heartbeatTime: 24 * 60 * 60 * 1000,
    uid: target.slot.loginUid,
    headers: { Cookie: cookieHeader(target.slot) },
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
  sleep?: (ms: number, signal: AbortSignal) => Promise<void>
  now?: () => number
  random?: () => number
  onStatus?: (status: string) => void
}): Promise<void> {
  const connect = input.connect ?? openLiveSocket
  const now = input.now ?? Date.now
  const random = input.random ?? Math.random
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
  let attempt = 0
  input.onStatus?.('idle')
  while (!input.signal.aborted) {
    const target = input.target()
    const port = input.port()
    if (!target || port === null) {
      input.onStatus?.('waiting')
      await sleep(1000, input.signal)
      continue
    }
    const started = now()
    let lastReply = started
    let lastDanmu = started
    let lastFlush = started
    let closed = false
    const buffer: IncomingDanmu[] = []
    let socket: LiveSocket | null = null
    let beat: ReturnType<typeof setInterval> | null = null
    input.onStatus?.('connected')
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
      socket.onDanmu((payload) => {
        try {
          const parsed = parseDanmu(payload, now())
          if (!parsed) return
          lastDanmu = now()
          buffer.push(parsed)
        } catch {
          /* isolated */
        }
      })
      while (!input.signal.aborted && !closed) {
        if (now() - started >= STABLE_MS) attempt = 0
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
    } catch {
      input.onStatus?.('reconnecting')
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
    input.onStatus?.('reconnecting')
    const wait = backoffMs(attempt, random())
    attempt = Math.min(attempt + 1, 6)
    await sleep(wait, input.signal)
  }
  input.onStatus?.('stopped')
}
