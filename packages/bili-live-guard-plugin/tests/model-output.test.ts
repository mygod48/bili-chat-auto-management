import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { nextParseStreak, parseModelOutput } from '../src/analysis/model-output.ts'
import { DEFAULT_BAN_SCENES, reviewPrompt, SYSTEM_PROMPT } from '../src/analysis/prompt.ts'
import { Runtime } from '../src/dsh/runtime.ts'

test('the model instructions do not carry login material', () => {
  assert.equal(/SESSDATA|bili_jct|\btoken\b/i.test(SYSTEM_PROMPT), false)
  assert.equal(reviewPrompt(''), SYSTEM_PROMPT)
  assert.match(reviewPrompt('广告一律 REMOVED'), /广告一律 REMOVED/)
  const client = readFileSync(new URL('../client/client.js', import.meta.url), 'utf8')
  assert.match(client, new RegExp(DEFAULT_BAN_SCENES.split('\n')[0].replace(/[.*+?^${}()|[\]\\]/g, '\\$&')))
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
  assert.equal(sure.items[0]?.verdict, 'REMOVED')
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
          uid: 50 + index,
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
