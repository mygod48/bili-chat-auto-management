import assert from 'node:assert/strict'
import test from 'node:test'
import {
  arm,
  decideAttempt,
  effectiveBanEnabled,
  emptyGov,
  minuteOf,
  noteOutbound,
  quotaRemaining,
  resetCircuit,
  rollToMinute,
} from '../src/analysis/governance.ts'
import { classifyBanResponse, describeModeration } from '../src/analysis/ban.ts'

const base = {
  autoBan: true,
  banHour: 0,
  limit: 10,
  minuteIndex: 0,
  verdict: 'BANNED' as const,
  confidence: 'HIGH' as const,
  source: 'local_rule',
  category: 'spam',
  whitelisted: false,
  selfCheckOk: true,
}

test('dry-run and permanent settings do not send', () => {
  const armed = arm(emptyGov(0)).snapshot
  assert.equal(effectiveBanEnabled(armed), true)
  assert.equal(effectiveBanEnabled(emptyGov(0)), false)
  const dry = decideAttempt(armed, { ...base, autoBan: false })
  assert.equal(dry.status, 'skip')
  assert.equal(dry.send, false)
  const forever = decideAttempt(armed, { ...base, banHour: -1 })
  assert.equal(forever.status, 'blocked_permanent')
  assert.equal(forever.send, false)
  const reviewed = decideAttempt(emptyGov(0), { ...base, autoBan: false, source: 'spam_review', confirmedSpam: true })
  assert.equal(reviewed.status, 'skip')
  assert.equal(reviewed.send, false)
  const reviewedOn = decideAttempt(armed, { ...base, source: 'spam_review', confirmedSpam: true })
  assert.equal(reviewedOn.send, true)
  const blocked = decideAttempt({ ...emptyGov(0), phase: 'circuitOpen' }, { ...base, source: 'spam_review', confirmedSpam: true })
  assert.equal(blocked.status, 'circuit')
})

test('failed sends consume the minute quota', () => {
  let snapshot = arm(emptyGov(0)).snapshot
  snapshot = noteOutbound(snapshot, 'unknown', 0)
  assert.equal(snapshot.sent, 1)
  assert.equal(snapshot.failures, 1)
  assert.equal(quotaRemaining(snapshot, 1, 0), 0)
  const blocked = decideAttempt(snapshot, { ...base, limit: 1 })
  assert.equal(blocked.status, 'rate_limited')
  assert.equal(blocked.send, false)
  const ignored = noteOutbound(arm(emptyGov(60_000)).snapshot, 'ignored', minuteOf(60_000))
  assert.equal(ignored.sent, 1)
  assert.equal(ignored.failures, 0)
})

test('the execution state machine degrades, pauses, and opens after two failed minutes', () => {
  let snapshot = arm(emptyGov(0)).snapshot
  snapshot = noteOutbound(snapshot, 'login', 0)
  assert.equal(snapshot.phase, 'degraded')
  assert.equal(effectiveBanEnabled(snapshot), false)
  snapshot = arm(emptyGov(0)).snapshot
  snapshot = noteOutbound(snapshot, 'permission', 0)
  assert.equal(snapshot.phase, 'circuitOpen')
  assert.equal(arm(snapshot).ok, false)
  snapshot = arm(emptyGov(0)).snapshot
  snapshot = noteOutbound(snapshot, 'rate', 0)
  assert.equal(snapshot.pausedMinute, 0)
  snapshot = rollToMinute(snapshot, 1)
  assert.equal(snapshot.failMinuteStreak, 1)
  assert.equal(snapshot.phase, 'armed')
  snapshot = noteOutbound(snapshot, 'unknown', 1)
  snapshot = rollToMinute(snapshot, 2)
  assert.equal(snapshot.phase, 'circuitOpen')
  snapshot = resetCircuit(snapshot)
  assert.equal(snapshot.phase, 'idle')
  assert.equal(snapshot.failMinuteStreak, 0)
  assert.equal(classifyBanResponse(0, '0'), 'ok')
  assert.equal(classifyBanResponse(-101, ''), 'login')
  assert.equal(classifyBanResponse(17002, ''), 'permission')
  assert.equal(classifyBanResponse(9, '已经禁言'), 'ignored')
  assert.equal(classifyBanResponse(100004, '不能禁言自己哦'), 'ignored')
  const self = describeModeration('ban', '26924576', { kind: 'ignored', code: 100004, message: '不能禁言自己哦' })
  assert.equal(self.ok, false)
  assert.match(self.message, /^禁言 26924576：不能禁言自己哦 \(100004\) 〔100004〕原因：/)
  const clearedKind = classifyBanResponse(100004, '用户已被撤销禁言啦')
  assert.equal(clearedKind, 'ignored')
  const cleared = describeModeration('unban', '42', { kind: clearedKind, code: 100004, message: '用户已被撤销禁言啦' })
  assert.equal(cleared.ok, true)
  assert.match(cleared.message, /解禁 42/)
  assert.equal(cleared.message.includes('不能禁言自己'), false)
  assert.equal(cleared.message.includes('登录 UID'), false)
})
