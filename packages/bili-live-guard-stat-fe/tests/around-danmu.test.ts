import assert from 'node:assert/strict'
import test from 'node:test'
import { aroundDanmu, reconnectWaitSeconds } from '../src/format.ts'

test('context keeps ten danmaku from the same user and drops everyone else', () => {
  const rows = Array.from({ length: 40 }, (_, index) => ({
    uid: index % 2 === 0 ? '7' : '8',
    text: String(index),
  }))
  const around = aroundDanmu(rows, 20)
  assert.equal(around.length, 10)
  assert.equal(around.every((item) => item.row.uid === '7'), true)
  assert.equal(around.filter((item) => item.current).length, 1)
  assert.equal(around.find((item) => item.current)?.row.text, '20')
  const head = aroundDanmu(rows, 0)
  assert.equal(head.length, 10)
  assert.equal(head[0]?.current, true)
  assert.equal(head.every((item) => item.row.uid === '7'), true)
  const only = aroundDanmu(
    [
      { uid: '1', text: 'a' },
      { uid: '2', text: 'b' },
    ],
    1,
  )
  assert.deepEqual(
    only.map((item) => item.row.text),
    ['b'],
  )
  assert.deepEqual(aroundDanmu(rows, -1), [])
  assert.equal(reconnectWaitSeconds(15_000, 4_200), 11)
  assert.equal(reconnectWaitSeconds(1_000, 5_000), 0)
  assert.equal(reconnectWaitSeconds(null, 0), null)
})
