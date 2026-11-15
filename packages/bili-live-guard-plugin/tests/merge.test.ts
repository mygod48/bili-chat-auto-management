import assert from 'node:assert/strict'
import test from 'node:test'
import { mergeByUser } from '../src/analysis/merge.ts'

test('merged verdict and confidence are chosen independently', () => {
  const merged = mergeByUser([
    {
      msgId: '1',
      uid: 5,
      ts: 1,
      text: 'a',
      verdict: 'FLAGGED',
      confidence: 'HIGH',
      category: 'ad',
      source: 'local_rule',
      reason: '广告模板',
    },
    {
      msgId: '2',
      uid: 5,
      ts: 2,
      text: 'b',
      verdict: 'REMOVED',
      confidence: 'LOW',
      category: 'abuse',
      source: 'model',
      reason: '攻击',
    },
    {
      msgId: '3',
      uid: 8,
      ts: 2,
      text: 'c',
      verdict: 'APPROVED',
      confidence: 'MEDIUM',
      category: 'chat',
      source: 'model',
      reason: '普通',
    },
  ])
  const user = merged.find((item) => item.uid === 5)
  assert.equal(user?.verdict, 'REMOVED')
  assert.equal(user?.confidence, 'HIGH')
  assert.equal(user?.category, 'abuse')
  assert.deepEqual(user?.msgIds, ['1', '2'])
  assert.equal(merged.length, 2)
})
