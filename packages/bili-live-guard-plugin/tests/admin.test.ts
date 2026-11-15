import assert from 'node:assert/strict'
import test from 'node:test'
import { adminMessages, parseAdminReply } from '../src/analysis/admin.ts'
import { silentFields } from '../src/analysis/ban.ts'
import { registerGuardTools } from '../src/dsh/tools.ts'

test('admin commands keep the last three turns and parse ban actions', () => {
  const history = []
  for (let i = 0; i < 5; i += 1) {
    history.push({ role: 'user' as const, content: `u${i}` })
    history.push({ role: 'assistant' as const, content: `a${i}` })
  }
  const messages = adminMessages(history, '禁言 42')
  assert.equal(messages.at(-1)?.content, '禁言 42')
  assert.equal(messages.length, 7)
  assert.equal(messages[0]?.content, 'u2')
  const parsed = parseAdminReply('{"reply":"好","actions":[{"op":"ban","uid":42},{"op":"unban","uid":"7"},{"op":"nope","uid":1}]}')
  assert.equal(parsed.reply, '好')
  assert.deepEqual(parsed.actions, [
    { op: 'ban', uid: 42, duration: { kind: 'session' } },
    { op: 'unban', uid: 7, duration: { kind: 'session' } },
  ])
  const timed = parseAdminReply('{"reply":"好","actions":[{"op":"ban","uid":9,"duration":{"kind":"hours","hours":2}},{"op":"ban","uid":8,"minutes":30},{"op":"ban","uid":3,"duration":{"kind":"permanent"}}]}')
  assert.deepEqual(timed.actions.map((item) => item.duration), [
    { kind: 'hours', hours: 2 },
    { kind: 'hours', hours: 1, roundedFromMinutes: 30 },
    { kind: 'permanent' },
  ])
})

test('ban durations map to bilibili type and hour', () => {
  assert.deepEqual(silentFields({ kind: 'session' }), { type: '2', hour: '0' })
  assert.deepEqual(silentFields({ kind: 'hours', hours: 3 }), { type: '1', hour: '3' })
  assert.deepEqual(silentFields({ kind: 'permanent' }), { type: '0', hour: '-1' })
})

test('ban tools are skipped when the host has no tools service', () => {
  assert.equal(registerGuardTools({}, { banUser: async () => ({ ok: true, message: '' }), unbanUser: async () => ({ ok: true, message: '' }) }), 0)
})
