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
    { op: 'ban', uid: '42', duration: { kind: 'session' } },
    { op: 'unban', uid: '7', duration: { kind: 'session' } },
  ])
  const timed = parseAdminReply('{"reply":"好","actions":[{"op":"ban","uid":9,"duration":{"kind":"hours","hours":2}},{"op":"ban","uid":8,"minutes":30},{"op":"ban","uid":3,"duration":{"kind":"permanent"}}]}')
  assert.deepEqual(timed.actions.map((item) => item.duration), [
    { kind: 'hours', hours: 2 },
    { kind: 'hours', hours: 1, roundedFromMinutes: 30 },
    { kind: 'permanent' },
  ])
  const policy = parseAdminReply('{"reply":"好","actions":[],"policy":{"op":"operate","instruction":"嘲讽体重也禁言"}}')
  assert.deepEqual(policy.policy, { op: 'operate', instruction: '嘲讽体重也禁言' })
  assert.equal(parseAdminReply('{"reply":"好","actions":[]}').policy, null)
})

test('ban durations map to bilibili type and hour', () => {
  assert.deepEqual(silentFields({ kind: 'session' }), { type: '2', hour: '0' })
  assert.deepEqual(silentFields({ kind: 'hours', hours: 3 }), { type: '1', hour: '3' })
  assert.deepEqual(silentFields({ kind: 'permanent' }), { type: '0', hour: '-1' })
})

test('policy tools operate one anchor and read the current anchor', async () => {
  const names: string[] = []
  const tools = new Map<string, { execute: (args: unknown) => Promise<{ text?: string }> }>()
  registerGuardTools({
    tools: {
      register(definition: { name: string; execute: (args: unknown) => Promise<{ text?: string }> }) {
        names.push(definition.name)
        tools.set(definition.name, definition)
      },
    },
  }, {
    banUser: async () => ({ ok: true, message: '' }),
    unbanUser: async () => ({ ok: true, message: '' }),
    getBanPolicy: () => ({ ok: true, message: '已保存的尺度', policy: 'BANNED：骂人', usingDefault: false }),
    getCurrentBanPolicy: () => ({ ok: true, message: '已保存的尺度', policy: 'BANNED：骂人', usingDefault: false }),
    setBanPolicy: () => ({ ok: true, message: '' }),
    saveBanPolicy: async () => ({ ok: true, message: '已更新并整理禁言规则', policy: 'BANNED：骂人' }),
    operateBanPolicy: async (uid, instruction) => ({ ok: true, message: `${uid}:${instruction}`, policy: 'BANNED：骂人' }),
    tidyBanPolicy: async () => ({ ok: true, message: '已整理禁言规则', policy: 'BANNED：骂人' }),
  })
  assert.equal(names.includes('bili_live_guard_operate_ban_policy'), true)
  assert.equal(names.includes('bili_live_guard_get_current_ban_policy'), true)
  assert.equal(names.includes('bili_live_guard_tidy_ban_policy'), true)
  const current = await tools.get('bili_live_guard_get_current_ban_policy')?.execute({})
  assert.match(current?.text ?? '', /骂人/)
  const missing = await tools.get('bili_live_guard_operate_ban_policy')?.execute({ anchor_uid: 'x', instruction: '加一条' })
  assert.match(missing?.text ?? '', /正整数/)
  const operated = await tools.get('bili_live_guard_operate_ban_policy')?.execute({ anchor_uid: '42', instruction: '嘲讽体重也禁言' })
  assert.match(operated?.text ?? '', /42:嘲讽体重也禁言/)
  const blank = await tools.get('bili_live_guard_tidy_ban_policy')?.execute({})
  assert.match(blank?.text ?? '', /已整理禁言规则/)
  const badUid = await tools.get('bili_live_guard_tidy_ban_policy')?.execute({ anchor_uid: 'no' })
  assert.match(badUid?.text ?? '', /正整数/)
})

test('ban tools are skipped when the host has no tools service', () => {
  assert.equal(
    registerGuardTools({}, {
      banUser: async () => ({ ok: true, message: '' }),
      unbanUser: async () => ({ ok: true, message: '' }),
      getBanPolicy: () => ({ ok: true, message: '', policy: '', usingDefault: true }),
      getCurrentBanPolicy: () => ({ ok: true, message: '', policy: '', usingDefault: true }),
      setBanPolicy: () => ({ ok: true, message: '' }),
      saveBanPolicy: async () => ({ ok: true, message: '', policy: '' }),
      operateBanPolicy: async () => ({ ok: true, message: '', policy: '' }),
      tidyBanPolicy: async () => ({ ok: true, message: '', policy: '' }),
    }),
    0,
  )
})
