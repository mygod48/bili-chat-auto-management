import assert from 'node:assert/strict'
import test from 'node:test'
import { appendCapped, FAILURE_RETRY_MS, liveRequestHeaders, runCollector } from '../src/collector/collector.ts'
import type { AccountSlot } from '../src/analysis/session-store.ts'

const slot: AccountSlot = {
  loginUid: 1,
  roomId: 9,
  anchorUid: 2,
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

test('a failed connection is marked failed and retried after 3 seconds', async () => {
  const statuses: string[] = []
  const waits: number[] = []
  const controller = new AbortController()
  await runCollector({
    signal: controller.signal,
    target: () => ({ roomId: slot.roomId, slot }),
    port: () => 7001,
    post: async () => true,
    connect() {
      throw new Error('danmu info -352')
    },
    sleep: async (ms) => {
      waits.push(ms)
      if (waits.filter((item) => item === FAILURE_RETRY_MS).length >= 1) controller.abort()
    },
    now: () => 0,
    onStatus: (status) => statuses.push(status),
  })
  assert.equal(statuses.includes('failed'), true)
  assert.equal(waits.includes(FAILURE_RETRY_MS), true)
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
