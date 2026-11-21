import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { Runtime } from '../src/dsh/runtime.ts'

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
}

function mockFetch(): typeof fetch {
  return (async (input) => {
    const url = String(input)
    if (url.includes('room_id_by_uid')) return jsonResponse({ code: 0, data: { room_id: 321 } })
    if (url.includes('/card')) return jsonResponse({ data: { card: { name: '阿测试' } } })
    if (url.includes('get_info')) return jsonResponse({ code: 0, data: { live_status: 1, live_time: '2026-01-01 00:00:00' } })
    return jsonResponse({}, 404)
  }) as typeof fetch
}

const ORIGINAL = 'BANNED：骂人\nFLAGGED：广告\nIGNORE：玩笑'
const EDITED = 'BANNED：嘲讽体重记为高风险。\nFLAGGED：广告。\nIGNORE：玩笑。'
const TIDIED = 'BANNED：把嘲讽体重视为高风险。\nFLAGGED：广告、导流。\nIGNORE：玩笑不要禁言。'

test('rule edits tidy wording and admin commands stay on the current anchor', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'guard-policy-'))
  let mode = 'operate'
  const runtime = new Runtime({
    dataDir: dir,
    config: { anchor_uid: '42' },
    fetchImpl: mockFetch(),
    completer: async (system) => {
      if (system.includes('管理员助手')) {
        if (mode === 'get') return '{"reply":"我来看规则","actions":[],"policy":{"op":"get"}}'
        return '{"reply":"按你的要求改","actions":[],"policy":{"op":"operate","instruction":"嘲讽体重也禁言"}}'
      }
      if (system.includes('按说明修改')) return EDITED
      if (mode === 'drop' && system.includes('文字和语序')) return 'BANNED：\nFLAGGED：广告。\nIGNORE：玩笑。'
      if (system.includes('文字和语序')) return TIDIED
      return ''
    },
  })
  try {
    const saved = await runtime.savePreset({
      name: '晚间场',
      anchor_uid: 42,
      spam_only_when_live: true,
      ban_policy: ORIGINAL,
    })
    assert.equal(saved.preset?.config.spam_only_when_live, true)
    const other = await runtime.savePreset({ name: '日间场', anchor_uid: 99, ban_policy: ORIGINAL })
    assert.equal(other.ok, true)
    const listed = runtime.getCurrentBanPolicy()
    assert.match(listed.message, /已保存的主播规则/)
    assert.match(listed.policy, /42/)
    assert.match(listed.policy, /99/)

    const operated = await runtime.operateBanPolicy('42', '嘲讽体重也禁言')
    assert.equal(operated.ok, true)
    assert.match(operated.policy, /把嘲讽体重视为高风险/)
    assert.match(runtime.getBanPolicy('99').policy, /骂人/)
    assert.doesNotMatch(runtime.getBanPolicy('99').policy, /嘲讽体重/)

    mode = 'drop'
    const dropped = await runtime.tidyBanPolicy('42')
    assert.equal(dropped.ok, false)
    assert.match(runtime.getBanPolicy('42').policy, /把嘲讽体重视为高风险/)

    mode = 'get'
    const reply = await runtime.adminCommand('看看当前规则', [])
    assert.match(reply.reply, /把嘲讽体重视为高风险/)
    assert.doesNotMatch(reply.reply, /99/)

    mode = 'operate'
    const changed = await runtime.adminCommand('把规则改一下', [])
    assert.match(changed.reply, /已更新并整理禁言规则/)
    assert.match(changed.reply, /把嘲讽体重视为高风险/)
    assert.match(runtime.getBanPolicy('99').policy, /^BANNED：骂人/)
  } finally {
    runtime.close()
    rmSync(dir, { recursive: true, force: true })
  }
})

test('previewing a scale returns the draft and leaves the saved preset alone', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'guard-policy-preview-'))
  let seen = ''
  const runtime = new Runtime({
    dataDir: dir,
    fetchImpl: mockFetch(),
    completer: async (system, user) => {
      if (seen === '') seen = `${system}\n${user}`
      if (system.includes('按说明修改') || system.includes('按主播的实际情况调整')) return EDITED
      if (system.includes('文字和语序')) return TIDIED
      return ''
    },
  })
  try {
    await runtime.savePreset({
      name: '晚间场',
      anchor_uid: 42,
      anchor_profile: '健身主播',
      ban_policy: ORIGINAL,
    })
    const preview = await runtime.previewBanPolicy(ORIGINAL, '嘲讽体重也禁言', '健身主播，别把训练口号禁了')
    assert.equal(preview.ok, true)
    assert.equal(preview.policy, EDITED)
    assert.match(seen, /别把训练口号禁了/)
    assert.match(seen, /称呼：/)
    assert.match(seen, /不要编造称呼/)
    assert.match(runtime.getBanPolicy('42').policy, /^BANNED：骂人/)
    seen = ''
    const blank = await runtime.previewBanPolicy(ORIGINAL, '   ', '健身主播')
    assert.equal(blank.ok, false)
    assert.equal(seen, '')
    const missing = await runtime.previewBanPolicy(EDITED, '', '   ', 'profile')
    assert.equal(missing.ok, false)
    const adapted = await runtime.previewBanPolicy(EDITED, '', '健身主播，训练口号不要禁', 'profile')
    assert.equal(adapted.ok, true)
    assert.equal(adapted.policy, EDITED)
    assert.match(seen, /按主播的实际情况调整/)
    assert.match(seen, /训练口号不要禁/)
    assert.match(seen, /称呼：/)
    assert.match(seen, /不要编造称呼/)
    assert.match(seen, /嘲讽体重记为高风险/)
    assert.match(runtime.getBanPolicy('42').policy, /^BANNED：骂人/)
    seen = ''
    const operated = await runtime.operateBanPolicy('42', '嘲讽体重也禁言')
    assert.equal(operated.ok, true)
    assert.match(seen, /健身主播/)
  } finally {
    runtime.close()
    rmSync(dir, { recursive: true, force: true })
  }
})
