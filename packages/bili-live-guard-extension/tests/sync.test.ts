import assert from 'node:assert/strict'
import test from 'node:test'
import { buildSyncPayload, postSessionSync, syncNotice } from '../src/sync.ts'
import { emptyStatus } from '../src/types.ts'

const payload = buildSyncPayload({
  cookies: { SESSDATA: 'sess', bili_jct: 'jct', DedeUserID: '7' },
  roomId: '5',
  anchorUid: '9',
  loginUid: '7',
  now: 1_000,
})

test('the notice distinguishes a finished sync from a silent DSH service', () => {
  const synced = emptyStatus().sync
  synced.state = 'ok'
  assert.equal(syncNotice({ sync: synced, copied: true }), '已经同步，插件 token 已复制到剪贴板')
  const timedOut = emptyStatus().sync
  timedOut.state = 'error'
  timedOut.reason = 'timeout'
  assert.equal(syncNotice({ sync: timedOut, copied: true }), 'DSH服务没有响应')
})

test('a DSH call that does not return within the deadline is a timeout', async () => {
  const result = await postSessionSync({
    payload,
    token: 'jct',
    now: 1_000,
    timeoutMs: 40,
    fetchImpl: (_input, init) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          reject(new DOMException('The operation was aborted', 'TimeoutError'))
        })
      }),
  })
  assert.equal(result.reason, 'timeout')
  assert.equal(result.error, 'DSH服务没有响应')
})
