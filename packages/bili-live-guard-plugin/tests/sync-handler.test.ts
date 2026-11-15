import assert from 'node:assert/strict'
import test from 'node:test'
import { evaluateSync } from '../src/analysis/sync-handler.ts'

const body = JSON.stringify({
  cookies: { SESSDATA: 'sess', bili_jct: 'jct', DedeUserID: '7' },
  room_id: 5440,
  anchor_uid: 9,
  login_uid: 7,
  source: 'extension',
  ts: 1,
})

test('a matching cookie token gets a success payload', () => {
  const result = evaluateSync('jct', body)
  assert.equal(result.status, 200)
  assert.deepEqual(result.body, { ok: true, message: 'synced' })
})

test('a token that is not the bili_jct cookie is rejected', () => {
  const result = evaluateSync('other', body)
  assert.equal(result.status, 401)
  assert.equal(result.body.ok, false)
})
