import assert from 'node:assert/strict'
import test from 'node:test'
import {
  appendCapped,
  closeLiveClient,
  describeClose,
  describeError,
  FAILURE_RETRY_MS,
  liveRequestHeaders,
  runCollector,
  scrubLog,
} from '../src/collector/collector.ts'
import type { AccountSlot } from '../src/analysis/session-store.ts'

const slot: AccountSlot = {
  loginUid: '1',
  roomId: '9',
  anchorUid: '2',
  cookies: { SESSDATA: 's', bili_jct: 'j', DedeUserID: '1' },
}

test('the live danmaku list keeps the newest 200', () => {
  const items: number[] = []
  for (let i = 0; i < 205; i += 1) appendCapped(items, i, 200)
  assert.equal(items.length, 200)
  assert.equal(items[0], 5)
  assert.equal(items[199], 204)
})

test('live requests keep a browser user agent so bilibili does not return -352', () => {
  const headers = liveRequestHeaders('SESSDATA=a; bili_jct=b')
  assert.match(headers['User-Agent'], /Mozilla\/5\.0/)
  assert.equal(headers.Referer, 'https://live.bilibili.com/')
  assert.match(headers.Cookie, /bili_jct=b/)
})

test('a failed connection is marked failed and retried after 15 seconds', async () => {
  const statuses: string[] = []
  const waits: number[] = []
  const logs: string[] = []
  const controller = new AbortController()
  await runCollector({
    signal: controller.signal,
    target: () => ({ roomId: slot.roomId, slot }),
    port: () => 7001,
    post: async () => true,
    onLog: (line) => logs.push(line),
    connect() {
      throw new Error('danmu info -352')
    },
    sleep: async (ms) => {
      waits.push(ms)
      if (waits.reduce((sum, item) => sum + item, 0) >= FAILURE_RETRY_MS) controller.abort()
    },
    now: () => 0,
    onStatus: (status) => statuses.push(status),
  })
  assert.equal(statuses.includes('failed'), true)
  assert.ok(waits.reduce((sum, item) => sum + item, 0) >= FAILURE_RETRY_MS)
  assert.equal(FAILURE_RETRY_MS, 15_000)
  assert.equal(logs.some((line) => line.includes('弹幕连接抛错') && line.includes('danmu info -352')), true)
  assert.equal(logs.some((line) => line.includes('exit=throw') && line.includes('15 秒后重试')), true)
})

test('a socket that closes before live records the close code and the error', async () => {
  const logs: string[] = []
  const controller = new AbortController()
  let waited = 0
  await runCollector({
    signal: controller.signal,
    target: () => ({ roomId: slot.roomId, slot }),
    port: () => 7001,
    post: async () => true,
    onLog: (line) => logs.push(line),
    connect() {
      return {
        close() {},
        onDanmu() {},
        onHeartbeat() {},
        onLive() {},
        heartbeat() {},
        onError(handler: (detail: string) => void) {
          handler('Error: Unexpected server response: 403')
        },
        onClose(handler: (detail: string) => void) {
          handler('code=1006 reason=unexpected wasClean=false')
        },
      }
    },
    sleep: async (ms) => {
      waited += ms
      if (waited >= FAILURE_RETRY_MS) controller.abort()
    },
    now: () => 0,
  })
  const summary = logs.find((line) => line.includes('弹幕连接失败'))
  assert.ok(summary)
  assert.match(summary, /exit=socket-close/)
  assert.match(summary, /Unexpected server response: 403/)
  assert.match(summary, /code=1006/)
  assert.match(summary, /room=9/)
  assert.match(summary, /uid=1/)
})

test('error text drops cookie and token values', () => {
  assert.match(describeError(new Error('cookie SESSDATA=abc bili_jct=def token=ghi')), /SESSDATA=\[redacted\]/)
  assert.doesNotMatch(describeError(new Error('cookie SESSDATA=abc bili_jct=def token=ghi')), /abc|def|ghi/)
  assert.match(describeClose({ code: 1006, reason: 'bye', wasClean: false }), /code=1006/)
  assert.equal(scrubLog('key=secret'), 'key=[redacted]')
})

test('a missing room logs the caller reason before the 15 second retry', async () => {
  const logs: string[] = []
  const controller = new AbortController()
  let waited = 0
  await runCollector({
    signal: controller.signal,
    target: () => null,
    missingTarget: () => '房间号无效 slotRoom=空 lookedRoom=空',
    port: () => 7001,
    post: async () => true,
    onLog: (line) => logs.push(line),
    connect() {
      throw new Error('should not connect')
    },
    sleep: async (ms) => {
      waited += ms
      if (waited >= FAILURE_RETRY_MS) controller.abort()
    },
    now: () => 0,
  })
  assert.equal(logs.some((line) => line.includes('房间号无效 slotRoom=空') && line.includes('15 秒后重试')), true)
})

test('closing the client also closes the websocket when the library ignores close before live', () => {
  let library = 0
  let socket = 0
  closeLiveClient({
    close() {
      library += 1
    },
    ws: {
      close() {
        socket += 1
      },
    },
  })
  assert.equal(library, 1)
  assert.equal(socket, 1)
})

test('disconnect keeps the collector from opening a socket', async () => {
  let opened = 0
  const controller = new AbortController()
  await runCollector({
    signal: controller.signal,
    enabled: () => false,
    target: () => ({ roomId: slot.roomId, slot }),
    port: () => 7001,
    post: async () => true,
    connect() {
      opened += 1
      throw new Error('should not connect')
    },
    sleep: async () => {
      controller.abort()
    },
    now: () => 0,
  })
  assert.equal(opened, 0)
})

function danmu(text: string, id: string): unknown {
  const extra = JSON.stringify({ id_str: id })
  return {
    cmd: 'DANMU_MSG',
    info: [
      [0, 1, 25, 16777215, 1_700_000_000_000, 0, 0, '', 0, 0, 0, '', 0, '{}', '{}', { extra }],
      text,
      [42, '观众', 0],
      [],
      [],
      [],
      0,
      0,
    ],
  }
}

test('danmaku that arrives after the switch is off is dropped', async () => {
  let emit: ((payload: unknown) => void) | null = null
  let enabled = true
  let phase = 0
  const seen: string[] = []
  const controller = new AbortController()
  await runCollector({
    signal: controller.signal,
    enabled: () => enabled,
    target: () => ({ roomId: slot.roomId, slot }),
    port: () => 7001,
    post: async () => true,
    now: () => 1_000_000,
    connect() {
      return {
        close() {},
        onDanmu(handler: (payload: unknown) => void) {
          emit = handler
        },
        onHeartbeat() {},
        onClose() {},
        onLive(handler: () => void) {
          handler()
        },
        heartbeat() {},
      }
    },
    onDanmu(message) {
      seen.push(message.text)
    },
    sleep: async () => {
      phase += 1
      if (phase === 1) emit?.(danmu('在播', 'live-1'))
      else if (phase === 2) enabled = false
      else {
        emit?.(danmu('关掉以后', 'live-2'))
        controller.abort()
      }
    },
  })
  assert.deepEqual(seen, ['在播'])
})

test('a reconnect request leaves the 15 second wait early', async () => {
  let opened = 0
  let nudge = 0
  const waits: number[] = []
  const controller = new AbortController()
  await runCollector({
    signal: controller.signal,
    nudge: () => nudge,
    target: () => ({ roomId: slot.roomId, slot }),
    port: () => 7001,
    post: async () => true,
    now: () => 0,
    connect() {
      opened += 1
      if (opened === 1) throw new Error('down')
      controller.abort()
      return { close() {}, onDanmu() {}, onHeartbeat() {}, onClose() {}, onLive() {}, heartbeat() {} }
    },
    sleep: async (ms) => {
      waits.push(ms)
      if (opened === 1) nudge = 1
    },
  })
  assert.equal(opened, 2)
  assert.ok(waits.reduce((sum, item) => sum + item, 0) < FAILURE_RETRY_MS)
})

test('a drop after live shows a 15 second reconnect time', async () => {
  const statuses: string[] = []
  const stamps: Array<number | null> = []
  const controller = new AbortController()
  await runCollector({
    signal: controller.signal,
    target: () => ({ roomId: slot.roomId, slot }),
    port: () => 7001,
    post: async () => true,
    now: () => 5_000,
    connect() {
      return {
        close() {},
        onDanmu() {},
        onHeartbeat() {},
        onLive(handler: () => void) {
          handler()
        },
        onClose(handler: (detail: string) => void) {
          handler('code=1006')
        },
        heartbeat() {},
      }
    },
    onStatus: (status) => statuses.push(status),
    onRetryAt: (at) => {
      stamps.push(at)
    },
    sleep: async () => {
      if (stamps.some((at) => at === 20_000)) controller.abort()
    },
  })
  assert.equal(statuses.includes('connected'), true)
  assert.equal(statuses.includes('waiting'), true)
  assert.equal(stamps.includes(20_000), true)
})
