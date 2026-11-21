import { getCachedInfo, KeepLiveWS } from 'tiny-bilibili-ws'
import { parseDanmu } from './danmu.ts'
import { FLUSH_MAX, FLUSH_MIN, shouldFlush, type IncomingDanmu } from './filter.ts'
import { attachHint } from '../analysis/error-hint.ts'
import { cookieHeader, type AccountSlot } from '../analysis/session-store.ts'

export const HEARTBEAT_MS = 30_000
export const SILENCE_MS = 90_000
export const STABLE_MS = 5 * 60 * 1000
export const FAILURE_RETRY_MS = 15_000
export const LIVE_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/127.0.0.0 Safari/537.36'

export function liveRequestHeaders(cookie: string, roomId = ''): Record<string, string> {
  const room = /^[1-9]\d*$/.test(roomId) ? roomId : ''
  return {
    Cookie: cookie,
    'User-Agent': LIVE_USER_AGENT,
    Referer: room === '' ? 'https://live.bilibili.com/' : `https://live.bilibili.com/${room}`,
  }
}

export function appendCapped<T>(items: T[], item: T, limit: number): void {
  items.push(item)
  if (items.length > limit) items.splice(0, items.length - limit)
}

export function collectorLabel(status: string): string {
  if (status === 'connected') return '已连接'
  if (status === 'reconnecting') return '重新连接中'
  if (status === 'waiting') return '已断开'
  if (status === 'failed') return '连接失败'
  return '未连接'
}

export function closeLiveClient(client: { close(): void; ws?: { close?: () => void } | null }): void {
  try {
    client.close()
  } catch {
    /* the library close is a no-op until the live packet arrives */
  }
  const socket = client.ws
  if (socket && typeof socket.close === 'function') {
    try {
      socket.close()
    } catch {
      /* already closed */
    }
  }
}

const SECRET_KEY = /token|cookie|sessdata|bili_jct|buvid|^key$|auth/i

export function scrubLog(line: string): string {
  return line
    .replace(/SESSDATA[=:][^;\s&"]*/gi, 'SESSDATA=[redacted]')
    .replace(/bili_jct[=:][^;\s&"]*/gi, 'bili_jct=[redacted]')
    .replace(/(\btoken|\bkey)[=:][^;\s&"]*/gi, '$1=[redacted]')
    .replace(/[\r\n\t]+/g, ' ')
    .slice(0, 1200)
}

function redactValue(value: unknown, depth = 0, seen?: WeakSet<object>): unknown {
  if (depth > 4) return '[depth]'
  if (typeof value === 'string') return scrubLog(value).slice(0, 300)
  if (typeof value === 'bigint') return value.toString()
  if (!value || typeof value !== 'object') return value
  const objects = seen ?? new WeakSet<object>()
  if (objects.has(value)) return '[circular]'
  objects.add(value)
  if (value instanceof Error) return describeError(value)
  if (Array.isArray(value)) return value.slice(0, 8).map((item) => redactValue(item, depth + 1, objects))
  const out: Record<string, unknown> = {}
  for (const [key, item] of Object.entries(value as Record<string, unknown>).slice(0, 24)) {
    out[key] = SECRET_KEY.test(key)
      ? typeof item === 'string'
        ? `len=${item.length}`
        : '[redacted]'
      : redactValue(item, depth + 1, objects)
  }
  return out
}

export function describeError(error: unknown, depth = 0): string {
  if (depth > 3) return '[cause depth]'
  if (error instanceof Error) {
    const record = error as Error & Record<string, unknown>
    const extras: string[] = []
    for (const field of ['code', 'errno', 'syscall', 'address', 'port', 'status', 'statusCode']) {
      if (record[field] != null && record[field] !== '') extras.push(`${field}=${String(record[field])}`)
    }
    if (record.cause != null) extras.push(`cause=${describeError(record.cause, depth + 1)}`)
    const stack = error.stack
      ?.split('\n')
      .slice(1, 4)
      .map((line) => line.trim())
      .join(' | ')
    return scrubLog(`${error.name}: ${error.message}${extras.length ? ` ${extras.join(' ')}` : ''}${stack ? ` stack=${stack}` : ''}`)
  }
  if (typeof error === 'object' && error !== null) {
    try {
      return scrubLog(JSON.stringify(redactValue(error)))
    } catch {
      return scrubLog(Object.prototype.toString.call(error))
    }
  }
  return scrubLog(String(error))
}

export function describeClose(event: unknown): string {
  if (!event || typeof event !== 'object') return scrubLog(`close=${String(event)}`)
  const record = event as Record<string, unknown>
  const reason = record.reason
  let reasonText = ''
  if (typeof reason === 'string') reasonText = reason
  else if (reason instanceof Uint8Array) reasonText = new TextDecoder().decode(reason)
  else if (reason != null) reasonText = String(reason)
  return scrubLog(
    `code=${String(record.code ?? '-')} reason=${reasonText || '-'} wasClean=${String(record.wasClean)} type=${String(record.type ?? '-')}`,
  )
}

function retryLabel(): string {
  return `${FAILURE_RETRY_MS / 1000} 秒后重试`
}

export interface LiveTarget {
  roomId: string
  slot: AccountSlot
}

export interface LiveSocket {
  close(): void
  onDanmu(handler: (payload: unknown) => void): void
  onHeartbeat(handler: () => void): void
  onClose(handler: (detail: string) => void): void
  onError?(handler: (detail: string) => void): void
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

type CachedDanmuInfo = Awaited<ReturnType<typeof getCachedInfo>>

function formatDanmuInfo(room: CachedDanmuInfo[0], conf: CachedDanmuInfo[1], buvid: string): string {
  const data = room.data
  const hosts = Array.isArray(conf.data?.host_list) ? conf.data.host_list : []
  const hostText = hosts
    .slice(0, 4)
    .map((item) => `${item.host}:wss=${item.wss_port}/ws=${item.ws_port}/tcp=${item.port}`)
    .join(',')
  const token = conf.data?.token
  return scrubLog(
    `弹幕配置 roomCode=${room.code} roomMsg=${room.message || room.msg || '-'} longRoom=${data?.room_id ?? '-'} short=${data?.short_id ?? '-'} anchor=${data?.uid ?? '-'} liveStatus=${data?.live_status ?? '-'} locked=${data?.is_locked ?? '-'} hidden=${data?.is_hidden ?? '-'} encrypted=${data?.encrypted ?? '-'} pwdVerified=${data?.pwd_verified ?? '-'} shield=${data?.room_shield ?? '-'} confCode=${conf.code} confMsg=${conf.message || '-'} hosts=${hosts.length} [${hostText || '-'}] token=${typeof token === 'string' && token.length > 0} tokenLen=${typeof token === 'string' ? token.length : 0} buvid=${buvid.length > 0} buvidLen=${buvid.length}`,
  )
}

function hookLibraryConsole(roomId: string, onLog?: (line: string) => void): () => void {
  if (!onLog) return () => {}
  const warn = console.warn
  const error = console.error
  const report = (kind: string, args: unknown[]) => {
    const text = args.map((item) => (item instanceof Error ? describeError(item) : typeof item === 'string' ? item : describeError(item))).join(' ')
    if (!/连接失败|danmu|room id|buvid|Failed to|getDanmuInfo|websocket/i.test(text)) return
    onLog(attachHint('danmu', `库${kind} room=${roomId} ${scrubLog(text)}`))
  }
  console.warn = (...args: Parameters<Console['warn']>) => {
    report('警告', args)
    warn.apply(console, args)
  }
  console.error = (...args: Parameters<Console['error']>) => {
    report('错误', args)
    error.apply(console, args)
  }
  return () => {
    console.warn = warn
    console.error = error
  }
}

export async function openLiveSocket(target: LiveTarget, onLog?: (line: string) => void): Promise<LiveSocket> {
  const headers = liveRequestHeaders(cookieHeader(target.slot), target.roomId)
  const roomNumber = Number(target.roomId)
  const cookies = target.slot.cookies
  onLog?.(
    scrubLog(
      `请求弹幕配置 room=${target.roomId} roomNumber=${Number.isSafeInteger(roomNumber) ? roomNumber : 'unsafe'} uid=${target.slot.loginUid} anchor=${target.slot.anchorUid} sessdata=${cookies.SESSDATA.length > 0} sessdataLen=${cookies.SESSDATA.length} jct=${cookies.bili_jct.length > 0} jctLen=${cookies.bili_jct.length} dede=${cookies.DedeUserID.length > 0} referer=${headers.Referer}`,
    ),
  )
  let info: CachedDanmuInfo
  try {
    info = await getCachedInfo(roomNumber, { headers } as Parameters<typeof getCachedInfo>[1])
  } catch (error) {
    throw new Error(`弹幕配置请求失败 ${describeError(error)}`)
  }
  onLog?.(formatDanmuInfo(info[0], info[1], info[2] ?? ''))
  const restoreConsole = hookLibraryConsole(target.roomId, onLog)
  let live: KeepLiveWS
  try {
    live = new KeepLiveWS(roomNumber, {
      keepalive: false,
      heartbeatTime: 24 * 60 * 60 * 1000,
      uid: Number(target.slot.loginUid),
      headers,
    })
  } catch (error) {
    restoreConsole()
    throw error
  }
  const socketUrl = 'url' in live.options ? String(live.options.url ?? '') : ''
  onLog?.(scrubLog(`准备打开套接字 room=${target.roomId} url=${socketUrl || '-'} uid=${String(live.options.uid ?? '')}`))
  const errors: string[] = []
  const closes: string[] = []
  let onError: ((detail: string) => void) | null = null
  let onClose: ((detail: string) => void) | null = null
  const pushError = (detail: string) => {
    onLog?.(attachHint('danmu', `弹幕套接字错误 room=${target.roomId} ${detail}`))
    if (onError) onError(detail)
    else errors.push(detail)
  }
  const pushClose = (detail: string) => {
    onLog?.(`弹幕套接字关闭 room=${target.roomId} ${detail}`)
    if (onClose) onClose(detail)
    else closes.push(detail)
  }
  live.on('open', () => {
    onLog?.(`弹幕套接字已打开 room=${target.roomId} url=${socketUrl || '-'}`)
  })
  live.on('error', (event: unknown) => {
    pushError(describeError(event))
  })
  live.on('deserialize:error', (event: unknown) => {
    onLog?.(`弹幕包解析失败 room=${target.roomId} ${describeError(event)}`)
  })
  live.on('close', (event: unknown) => {
    pushClose(describeClose(event))
  })
  let stopped = false
  return {
    close: () => {
      stopped = true
      restoreConsole()
      closeLiveClient(live as { close(): void; ws?: { close?: () => void } | null })
    },
    onDanmu: (handler) => {
      live.on('DANMU_MSG', (payload) => {
        if (!stopped) handler(payload)
      })
    },
    onHeartbeat: (handler) => {
      live.on('heartbeat', () => handler())
    },
    onClose: (handler) => {
      onClose = handler
      for (const detail of closes.splice(0)) handler(detail)
    },
    onError: (handler) => {
      onError = handler
      for (const detail of errors.splice(0)) handler(detail)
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

async function pauseForRetry(
  ms: number,
  sleep: (ms: number, signal: AbortSignal) => Promise<void>,
  signal: AbortSignal,
  enabled: () => boolean,
  nudge: () => number,
  seen: number,
): Promise<'abort' | 'stop' | 'nudge' | 'timeout'> {
  let left = ms
  while (left > 0) {
    if (signal.aborted) return 'abort'
    if (!enabled()) return 'stop'
    if (nudge() !== seen) return 'nudge'
    const slice = Math.min(200, left)
    await sleep(slice, signal)
    left -= slice
  }
  if (signal.aborted) return 'abort'
  if (!enabled()) return 'stop'
  if (nudge() !== seen) return 'nudge'
  return 'timeout'
}

export async function runCollector(input: {
  signal: AbortSignal
  target: () => LiveTarget | null
  port: () => number | null
  post: (messages: IncomingDanmu[], target: LiveTarget) => Promise<boolean>
  connect?: (target: LiveTarget) => LiveSocket | Promise<LiveSocket>
  enabled?: () => boolean
  sleep?: (ms: number, signal: AbortSignal) => Promise<void>
  now?: () => number
  random?: () => number
  onStatus?: (status: string) => void
  onRetryAt?: (at: number | null) => void
  nudge?: () => number
  onLog?: (line: string) => void
  onDanmu?: (message: IncomingDanmu) => void
  onRoomBlock?: (payload: unknown) => void
  onDrop?: () => void
  missingTarget?: () => string
}): Promise<void> {
  const connect = input.connect ?? ((target: LiveTarget) => openLiveSocket(target, input.onLog))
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
  const nudge = input.nudge ?? (() => 0)
  let attempt = 0
  let seenNudge = nudge()
  let loggedPortGap = false
  const buffer: IncomingDanmu[] = []
  let bufferRoom = ''
  let lastFlush = now()
  input.onStatus?.('idle')
  while (!input.signal.aborted) {
    if (!enabled()) {
      input.onStatus?.('idle')
      await sleep(300, input.signal)
      continue
    }
    const port = input.port()
    if (port === null) {
      if (!loggedPortGap) {
        loggedPortGap = true
        input.onLog?.('本机弹幕服务端口还没就绪，暂不连接')
      }
      await sleep(300, input.signal)
      continue
    }
    loggedPortGap = false
    const target = input.target()
    if (!target) {
      input.onStatus?.('failed')
      input.onRetryAt?.(null)
      const why = input.missingTarget?.() ?? '没有房间或登录态'
      input.onLog?.(`${why}，${retryLabel()}`)
      const paused = await pauseForRetry(FAILURE_RETRY_MS, sleep, input.signal, enabled, nudge, seenNudge)
      if (paused === 'abort' || input.signal.aborted) break
      if (paused === 'stop' || !enabled()) {
        input.onStatus?.('idle')
        continue
      }
      continue
    }
    seenNudge = nudge()
    attempt += 1
    input.onRetryAt?.(null)
    const started = now()
    let lastReply = started
    let lastDanmu = started
    let closed = false
    let live = false
    let userStop = false
    let exit = 'loop'
    const errors: string[] = []
    const closes: string[] = []
    if (bufferRoom !== target.roomId) {
      buffer.length = 0
      bufferRoom = target.roomId
      lastFlush = started
    }
    let socket: LiveSocket | null = null
    let beat: ReturnType<typeof setInterval> | null = null
    let accept = true
    input.onStatus?.('reconnecting')
    input.onLog?.(
      `开始弹幕连接 第${attempt}次 room=${target.roomId} uid=${target.slot.loginUid} anchor=${target.slot.anchorUid} port=${port} retry=${FAILURE_RETRY_MS}ms`,
    )
    try {
      socket = await Promise.resolve(connect(target))
      if (!enabled() || input.signal.aborted) {
        userStop = !enabled()
        exit = userStop ? 'user-stop' : 'abort'
      } else {
      beat = setInterval(() => {
        try {
          socket?.heartbeat()
        } catch (error) {
          const detail = describeError(error)
          errors.push(detail)
          input.onLog?.(`心跳发送失败 room=${target.roomId} ${detail}`)
        }
      }, HEARTBEAT_MS)
      socket.onError?.((detail) => {
        errors.push(detail)
      })
      socket.onHeartbeat(() => {
        lastReply = now()
      })
      socket.onClose((detail) => {
        closed = true
        closes.push(detail || 'close')
      })
      socket.onLive(() => {
        live = true
        lastReply = now()
        input.onStatus?.('connected')
        input.onLog?.(`收到 live room=${target.roomId} uid=${target.slot.loginUid} elapsed=${now() - started}ms`)
      })
      socket.onRoomBlock?.((payload) => {
        try {
          input.onRoomBlock?.(payload)
        } catch (error) {
          input.onLog?.(`禁言广播处理失败 room=${target.roomId} ${describeError(error)}`)
        }
      })
      socket.onDanmu((payload) => {
        if (!accept || !enabled()) {
          if (!enabled()) {
            userStop = true
            closed = true
            try {
              socket?.close()
            } catch {
              /* already closing */
            }
          }
          return
        }
        try {
          const parsed = parseDanmu(payload, now())
          if (!parsed) {
            input.onDrop?.()
            return
          }
          lastDanmu = now()
          input.onDanmu?.(parsed)
          buffer.push(parsed)
        } catch (error) {
          input.onLog?.(`弹幕解析抛错 room=${target.roomId} ${describeError(error)}`)
        }
      })
      while (!input.signal.aborted && !closed) {
        if (!enabled()) {
          userStop = true
          exit = 'user-stop'
          break
        }
        if (shouldReconnect(now(), lastReply, lastDanmu)) {
          exit = 'heartbeat-silence'
          input.onLog?.(
            `心跳超时 room=${target.roomId} live=${live} silence=${now() - lastReply}ms threshold=${SILENCE_MS}ms lastDanmuAge=${now() - lastDanmu}ms`,
          )
          break
        }
        const next = input.target()
        if (!next || next.roomId !== target.roomId || next.slot.cookies.bili_jct !== target.slot.cookies.bili_jct) {
          exit = 'target-changed'
          input.onLog?.(
            `连接目标变化 room ${target.roomId}->${next?.roomId ?? '无'} uid ${target.slot.loginUid}->${next?.slot.loginUid ?? '无'} anchor ${target.slot.anchorUid}->${next?.slot.anchorUid ?? '无'} jctChanged=${next ? next.slot.cookies.bili_jct !== target.slot.cookies.bili_jct : true}`,
          )
          break
        }
        if (shouldFlush(buffer.length, now() - lastFlush)) {
          const batch = buffer.splice(0, FLUSH_MAX)
          const posted = await input.post(batch, target)
          if (!posted) buffer.unshift(...batch)
          lastFlush = now()
        }
        await sleep(500, input.signal)
      }
      if (input.signal.aborted && exit === 'loop') exit = 'abort'
      if (closed && exit === 'loop') exit = 'socket-close'
      }
    } catch (error) {
      exit = 'throw'
      const detail = describeError(error)
      errors.push(detail)
      input.onLog?.(attachHint('danmu', `弹幕连接抛错 room=${target.roomId} uid=${target.slot.loginUid} ${detail}`))
    } finally {
      accept = false
      if (beat) clearInterval(beat)
      try {
        socket?.close()
      } catch (error) {
        input.onLog?.(`关闭弹幕套接字失败 room=${target.roomId} ${describeError(error)}`)
      }
      if (!input.signal.aborted) {
        while (buffer.length >= FLUSH_MIN) {
          const rest = buffer.splice(0, FLUSH_MAX)
          const posted = await input.post(rest, target).catch(() => false)
          if (!posted) {
            buffer.unshift(...rest)
            break
          }
          lastFlush = now()
        }
      }
    }
    if (input.signal.aborted) break
    if (userStop || !enabled()) {
      input.onRetryAt?.(null)
      input.onStatus?.('idle')
      input.onLog?.(`已断开弹幕 room=${target.roomId}，不再自动重连`)
      continue
    }
    const head = live ? '弹幕连接中断' : '弹幕连接失败'
    input.onLog?.(
      attachHint(
        'danmu',
        `${head} 第${attempt}次 room=${target.roomId} uid=${target.slot.loginUid} anchor=${target.slot.anchorUid} exit=${exit} live=${live} elapsed=${now() - started}ms errors=${errors.length > 0 ? errors.join(' || ') : '-'} closes=${closes.length > 0 ? closes.join(' || ') : '-'}，${retryLabel()}`,
      ),
    )
    if (live) {
      input.onStatus?.('waiting')
      input.onRetryAt?.(now() + FAILURE_RETRY_MS)
    } else {
      input.onRetryAt?.(null)
      input.onStatus?.('failed')
    }
    const paused = await pauseForRetry(FAILURE_RETRY_MS, sleep, input.signal, enabled, nudge, seenNudge)
    input.onRetryAt?.(null)
    if (paused === 'abort' || input.signal.aborted) break
    if (paused === 'stop' || !enabled()) {
      input.onStatus?.('idle')
      input.onLog?.(`已断开弹幕 room=${target.roomId}，不再自动重连`)
      continue
    }
  }
  input.onStatus?.('stopped')
}
