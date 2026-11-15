import assert from 'node:assert/strict'
import test from 'node:test'
import { authorizeHeader, evaluateSync } from '../src/analysis/sync-handler.ts'

const body = JSON.stringify({
  cookies: { SESSDATA: 'sess', bili_jct: 'jct', DedeUserID: '7' },
  room_id: 5440,
  anchor_uid: 9,
  login_uid: 7,
  source: 'extension',
  ts: 1,
})

test('a matching cookie header gets a success payload', () => {
  const result = evaluateSync('jct', body)
  assert.equal(result.status, 200)
  assert.deepEqual(result.body, { ok: true, message: 'synced' })
  assert.equal(authorizeHeader('jct', 'jct'), true)
})

test('a header that is not the csrf cookie is rejected', () => {
  const result = evaluateSync('other', body)
  assert.equal(result.status, 401)
  assert.equal(result.body.ok, false)
  assert.equal(authorizeHeader('other', 'jct'), false)
  assert.equal(authorizeHeader(undefined, ''), false)
})

test('a body without a room is rejected', () => {
  const missing = JSON.stringify({ cookies: { bili_jct: 'jct' }, login_uid: 7 })
  const result = evaluateSync('jct', missing)
  assert.equal(result.status, 400)
  assert.equal(result.body.message, 'missing room')
})
