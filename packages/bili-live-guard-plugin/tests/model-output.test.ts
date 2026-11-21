import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { nextParseStreak, parseLiveModelOutput, parseModelOutput } from '../src/analysis/model-output.ts'
import { readIncoming } from '../src/analysis/pipeline.ts'
import { DEFAULT_BAN_SCENES, liveReviewPrompt, reviewPrompt, SYSTEM_PROMPT } from '../src/analysis/prompt.ts'
import { Runtime } from '../src/dsh/runtime.ts'

test('the model instructions do not carry login material', () => {
  assert.equal(/SESSDATA|bili_jct|\btoken\b/i.test(SYSTEM_PROMPT), false)
  assert.equal(reviewPrompt(''), SYSTEM_PROMPT)
  assert.match(reviewPrompt('广告一律 REMOVED'), /广告一律 BANNED/)
  const client = readFileSync(new URL('../client/client.js', import.meta.url), 'utf8')
  assert.match(client, new RegExp(DEFAULT_BAN_SCENES.split('\n')[0].replace(/[.*+?^${}()|[\]\\]/g, '\\$&')))
})

test('a posted batch accepts 50 danmu and rejects 51', () => {
  const messages = Array.from({ length: 50 }, (_, index) => ({
    msg_id: `m${index}`,
    uid: '42',
    text: '这是一句需要留下的话',
  }))
  assert.equal(readIncoming({ messages }).ok, true)
  const extra = readIncoming({ messages: [...messages, { msg_id: 'over', uid: '42', text: '多出来的一条' }] })
  assert.equal(extra.ok, false)
})

test('a live reply may omit approvals and short ids map back', () => {
  const none = parseLiveModelOutput('[]', ['aa', 'bb'])
  assert.equal(none.ok, true)
  if (!none.ok) return
  assert.deepEqual(none.items.map((item) => item.verdict), ['APPROVED', 'APPROVED'])
  assert.deepEqual(none.items.map((item) => item.msg_id), ['aa', 'bb'])
  const alerts = parseLiveModelOutput(
    JSON.stringify([
      { msg_id: 2, verdict: 'BANNED', confidence: 'HIGH', category: 'abuse', reason: '明确侮辱' },
    ]),
    ['aa', 'bb'],
  )
  assert.equal(alerts.ok, true)
  if (!alerts.ok) return
  assert.equal(alerts.items[0]?.verdict, 'APPROVED')
  assert.equal(alerts.items[0]?.msg_id, 'aa')
  assert.equal(alerts.items[1]?.verdict, 'BANNED')
  assert.equal(alerts.items[1]?.msg_id, 'bb')
  const broken = parseLiveModelOutput(
    JSON.stringify([{ msg_id: '1', verdict: 'NOPE', confidence: 'HIGH', category: 'abuse', reason: '骂人' }]),
    ['aa'],
  )
  assert.equal(broken.ok, false)
})

test('one invalid element voids the whole model batch', () => {
  const bad = parseModelOutput('not json', ['a'])
  assert.equal(bad.ok, false)
  const partial = parseModelOutput(
    JSON.stringify([
      { msg_id: 'a', verdict: 'REMOVED', confidence: 'HIGH', category: 'abuse', reason: '骂人' },
      { msg_id: 'b', verdict: 'NOPE', confidence: 'HIGH', category: 'abuse', reason: '骂人' },
    ]),
    ['a', 'b'],
  )
  assert.equal(partial.ok, false)
})

test('an unsure removal is lowered and never raised to high', () => {
  const parsed = parseModelOutput(
    JSON.stringify([{ msg_id: 'a', verdict: 'REMOVED', confidence: 'HIGH', category: '', reason: '' }]),
    ['a'],
  )
  assert.equal(parsed.ok, true)
  if (!parsed.ok) return
  assert.equal(parsed.items[0]?.verdict, 'FLAGGED')
  assert.notEqual(parsed.items[0]?.confidence, 'HIGH')
  const sure = parseModelOutput(
    JSON.stringify([{ msg_id: 'a', verdict: 'REMOVED', confidence: 'HIGH', category: 'abuse', reason: '明确侮辱' }]),
    ['a'],
  )
  assert.equal(sure.ok, true)
  if (!sure.ok) return
  assert.equal(sure.items[0]?.verdict, 'BANNED')
  assert.equal(sure.items[0]?.confidence, 'HIGH')
})

test('three parse failures warn without opening the ban circuit', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'barrage-parse-'))
  const runtime = new Runtime({
    dataDir: dir,
    completer: async () => 'not json',
    fetchImpl: async () => Response.json({ code: 0, data: { live_status: 0 } }),
  })
  try {
    for (let index = 0; index < 3; index += 1) {
      const result = await runtime.handleBatch([
        {
          msg_id: `m${index}`,
          uid: String(50 + index),
          uname: 'u',
          text: '这是一句需要模型看的话',
          ts: index,
          isAdmin: false,
          isGuard: false,
          emoticonOnly: false,
        },
      ])
      assert.equal(result.status, 200)
    }
    assert.deepEqual(runtime.db.listBanStatuses(), [])
    assert.equal(runtime.gov.phase, 'idle')
    assert.equal(runtime.db.listAlerts().some((alert) => alert.code === 'parse_error'), true)
    assert.equal(nextParseStreak(2, false).alert, true)
    assert.equal(nextParseStreak(3, true).streak, 0)
  } finally {
    runtime.close()
    rmSync(dir, { recursive: true, force: true })
  }
})

test('live review uses short ids and keeps unmentioned danmu approved', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'barrage-live-prompt-'))
  let system = ''
  let user = ''
  const runtime = new Runtime({
    dataDir: dir,
    completer: async (nextSystem, nextUser) => {
      system = nextSystem
      user = nextUser
      return JSON.stringify([{ msg_id: '2', verdict: 'FLAGGED', confidence: 'MEDIUM', category: 'insult', reason: '拿不准是不是在骂人' }])
    },
    fetchImpl: async () => Response.json({ code: 0, data: { live_status: 0 } }),
  })
  try {
    const result = await runtime.handleBatch([
      {
        msg_id: '7ee918c52aac2907619832f9556b01ae9465',
        uid: '42',
        uname: 'u',
        text: '今天这把还行',
        ts: 1,
        isAdmin: false,
        isGuard: false,
        emoticonOnly: false,
      },
      {
        msg_id: '165b073c00c89c5c31e1a482896b01ae7001',
        uid: '43',
        uname: 'v',
        text: '你说话能不能要点脸',
        ts: 2,
        isAdmin: false,
        isGuard: false,
        emoticonOnly: false,
      },
    ])
    assert.equal(result.status, 200)
    assert.equal(system, liveReviewPrompt(''))
    assert.match(system, /通过的弹幕不要出现/)
    assert.equal(system.includes('7ee918c52aac2907619832f9556b01ae9465'), false)
    assert.match(user, /"msg_id":"1"/)
    assert.match(user, /"msg_id":"2"/)
    assert.equal(user.includes('7ee918c52aac2907619832f9556b01ae9465'), false)
    assert.equal(reviewPrompt(''), SYSTEM_PROMPT)
    assert.match(SYSTEM_PROMPT, /APPROVED/)
    const verdicts = runtime.db.recentVerdicts()
    const passed = verdicts.find((item) => item.uid === '42')
    const flagged = verdicts.find((item) => item.uid === '43')
    assert.equal(passed?.verdict, 'APPROVED')
    assert.equal(flagged?.verdict, 'FLAGGED')
    assert.equal(flagged?.reason, '拿不准是不是在骂人')
  } finally {
    runtime.close()
    rmSync(dir, { recursive: true, force: true })
  }
})
