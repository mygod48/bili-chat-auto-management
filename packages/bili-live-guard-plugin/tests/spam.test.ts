import assert from 'node:assert/strict'
import test from 'node:test'
import { classifyBatch, createFilterState, shouldFlush } from '../src/collector/filter.ts'
import { backoffMs, shouldReconnect, SILENCE_MS } from '../src/collector/collector.ts'

test('spam counts across flushes and does not reset when a batch fills up', () => {
  const state = createFilterState()
  const context = {
    nowMs: 0,
    anchorUid: 9,
    loginUid: 7,
    whitelist: [],
    windowSeconds: 10,
    threshold: 5,
  }
  const first = [0, 1, 2].map((ts) => ({
    msg_id: `a${ts}`,
    uid: 42,
    uname: 'u',
    text: `hello ${ts}`,
    ts,
    isAdmin: false,
    isGuard: false,
    emoticonOnly: false,
  }))
  const early = classifyBatch(state, first, context)
  assert.equal(early.every((row) => row.spam === false), true)
  const second = [3, 4].map((ts) => ({
    msg_id: `b${ts}`,
    uid: 42,
    uname: 'u',
    text: `hello ${ts}`,
    ts,
    isAdmin: false,
    isGuard: false,
    emoticonOnly: false,
  }))
  const later = classifyBatch(state, second, context)
  assert.equal(later[0]?.spam, false)
  assert.equal(later[1]?.spam, true)
  assert.equal(later[1]?.verdict, 'REMOVED')
  assert.equal(later[1]?.confidence, 'HIGH')
  assert.equal(state.hits.get(42)?.length, 5)
  assert.equal(shouldFlush(40, 0), true)
  assert.equal(shouldFlush(3, 1999), false)
  assert.equal(state.hits.get(42)?.length, 5)
  const expired = classifyBatch(state, [{
    msg_id: 'late',
    uid: 42,
    uname: 'u',
    text: 'hello later',
    ts: 20,
    isAdmin: false,
    isGuard: false,
    emoticonOnly: false,
  }], context)
  assert.equal(expired[0]?.spam, false)
})

test('reconnect backoff grows from one second and silence uses either clock', () => {
  assert.equal(backoffMs(0, 0), 1000)
  assert.equal(backoffMs(1, 0), 2000)
  assert.equal(backoffMs(2, 0), 4000)
  assert.equal(backoffMs(6, 0), 60_000)
  assert.equal(backoffMs(0, 1), 1251)
  assert.equal(shouldReconnect(SILENCE_MS, 0, SILENCE_MS), true)
  assert.equal(shouldReconnect(SILENCE_MS, SILENCE_MS, 0), false)
  assert.equal(shouldReconnect(SILENCE_MS - 1, 0, 0), false)
})
