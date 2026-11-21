import assert from 'node:assert/strict'
import test from 'node:test'
import { inspectLiveTab } from '../src/inspect.ts'
import { cookieChangeShouldSync, isCacheFresh, tabUpdateShouldInspect } from '../src/policy.ts'
import type { CacheEntry } from '../src/types.ts'

const cookies = [
  { name: 'SESSDATA', value: 'sess-value' },
  { name: 'bili_jct', value: 'jct-value' },
  { name: 'DedeUserID', value: '100' },
]

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

test('a short-id page reports the real room and does not call it the room id', async () => {
  const calls: string[] = []
  const result = await inspectLiveTab({
    pageUrl: 'https://live.bilibili.com/1?from=search',
    cookies,
    token: '',
    force: true,
    syncToPlugin: false,
    now: 1_700_000_000_000,
    cache: null,
    fetchImpl: (input) => {
      const url = String(input)
      calls.push(url)
      if (url.includes('get_info')) {
        return Promise.resolve(json({ code: 0, data: { uid: 9617619, room_id: 5440, short_id: 1 } }))
      }
      if (url.includes('get_by_uid')) {
        return Promise.resolve(json({ code: 0, data: { page: { total_count: 0 }, data: [] } }))
      }
      return Promise.reject(new Error(`unexpected ${url}`))
    },
  })
  assert.equal(result.status.candidateId, '1')
  assert.equal(result.status.roomId, '5440')
  assert.notEqual(result.status.roomId, result.status.candidateId)
  assert.equal(result.status.role, 'none')
  assert.equal(result.status.sync.state, 'idle')
  assert.equal(calls.some((url) => url.includes('room_id=1')), true)
  assert.equal(calls.some((url) => url.includes(':7001') || url.includes(':7071')), false)
})

test('sync tries 7071 after 7001 fails and sends the real room id', async () => {
  const ports: number[] = []
  const result = await inspectLiveTab({
    pageUrl: 'https://live.bilibili.com/h5/5440',
    cookies: [
      { name: 'SESSDATA', value: 'sess-value' },
      { name: 'bili_jct', value: 'jct-value' },
      { name: 'DedeUserID', value: '9617619' },
    ],
    token: 'jct-value',
    force: true,
    syncToPlugin: true,
    now: 1_700_000_000_000,
    cache: null,
    fetchImpl: (input, init) => {
      const url = String(input)
      if (url.includes('get_info')) {
        return Promise.resolve(json({ code: 0, data: { uid: 9617619, room_id: 5440, short_id: 1 } }))
      }
      if (url.includes('get_by_uid')) {
        return Promise.resolve(json({ code: 0, data: [] }))
      }
      const port = Number(new URL(url).port)
      ports.push(port)
      const header = new Headers(init?.headers).get('X-Plugin-Token')
      assert.equal(header, 'jct-value')
      const body = JSON.parse(String(init?.body)) as { room_id: string; login_uid: string; source: string }
      assert.equal(body.room_id, '5440')
      assert.equal(body.login_uid, '9617619')
      assert.equal(body.source, 'extension')
      assert.equal(JSON.stringify(body).includes('sess-value'), true)
      if (port === 7001) return Promise.reject(new Error('connect refused'))
      return Promise.resolve(json({ ok: true }))
    },
  })
  assert.deepEqual(ports, [7001, 7071])
  assert.equal(result.status.role, 'anchor')
  assert.equal(result.status.sync.state, 'ok')
  assert.equal(result.status.sync.port, 7071)
})

test('a fresh permission cache skips bilibili calls but still syncs', async () => {
  const cache: CacheEntry = {
    key: '5440:100',
    at: 1_000,
    loginUid: '100',
    candidateId: '5440',
    room: { roomId: '5440', shortId: '0', anchorUid: '9' },
    adminRoomIds: ['5440'],
    adminComplete: true,
  }
  let bilibiliCalls = 0
  const result = await inspectLiveTab({
    pageUrl: 'https://live.bilibili.com/blanc/5440',
    cookies,
    token: 'jct-value',
    force: false,
    syncToPlugin: true,
    now: 1_000 + 10_000,
    cache,
    fetchImpl: (input) => {
      const url = String(input)
      if (url.includes('bilibili.com')) {
        bilibiliCalls += 1
        return Promise.reject(new Error('cache miss'))
      }
      return Promise.resolve(json({ ok: true }))
    },
  })
  assert.equal(bilibiliCalls, 0)
  assert.equal(result.status.role, 'admin')
  assert.equal(result.status.sync.port, 7001)
  assert.equal(isCacheFresh(cache.at, 1_000 + 59_000), true)
  assert.equal(isCacheFresh(cache.at, 1_000 + 60_000), false)
})

test('tab and cookie triggers ignore unrelated events', () => {
  assert.equal(
    tabUpdateShouldInspect({
      active: true,
      status: 'complete',
      url: 'https://live.bilibili.com/blanc/5?x=1',
    }),
    true,
  )
  assert.equal(
    tabUpdateShouldInspect({ active: true, status: 'loading', url: 'https://live.bilibili.com/5' }),
    false,
  )
  assert.equal(cookieChangeShouldSync({ name: 'SESSDATA', domain: '.bilibili.com', removed: false }), true)
  assert.equal(cookieChangeShouldSync({ name: 'SESSDATA', domain: '.bilibili.com', removed: true }), false)
  assert.equal(cookieChangeShouldSync({ name: 'bili_jct', domain: '.bilibili.com', removed: false }), false)
})
