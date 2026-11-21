import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'
import Big from 'big.js'
import { flashCny, flashCost, readUsage } from '../src/analysis/cost.ts'
import { DEFAULT_CONFIG } from '../src/dsh/config.ts'
import { completeWithLlm } from '../src/analysis/llm.ts'
import { SYSTEM_PROMPT, reviewPrompt } from '../src/analysis/prompt.ts'
import { spotRows } from '../src/analysis/spot-check.ts'
import { Runtime } from '../src/dsh/runtime.ts'

test('usage keeps native input tokens and prices a peak hour at double the flash rate', () => {
  const native = readUsage({
    usage: { inputTokens: 1000, outputTokens: 200, cacheReadTokens: 400 },
  })
  assert.deepEqual(native, {
    inputTokens: 1000,
    outputTokens: 200,
    cacheReadTokens: 400,
    cacheWriteTokens: 0,
    totalTokens: 1600,
  })
  const prompt = readUsage({
    usage: { prompt_tokens: 100, completion_tokens: 20, prompt_cache_hit_tokens: 40, prompt_cache_miss_tokens: 60 },
  })
  assert.equal(prompt?.inputTokens, 60)
  assert.equal(prompt?.cacheReadTokens, 40)
  assert.equal(prompt?.outputTokens, 20)
  const peak = Date.parse('2026-11-16T02:00:00Z')
  const idle = Date.parse('2026-11-16T12:00:00Z')
  assert.equal(flashCost(native!, peak).peak, true)
  assert.equal(flashCost(native!, idle).peak, false)
  assert.equal(flashCny(native!, peak).toString(), flashCny(native!, idle).times(2).toString())
  const million = { inputTokens: 1_000_000, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, totalTokens: 1_000_000 }
  assert.equal(flashCny(million, idle).toString(), '1')
  assert.equal(flashCny({ ...million, inputTokens: 0, cacheReadTokens: 1_000_000 }, idle).toString(), '0.02')
  assert.equal(flashCny({ ...million, inputTokens: 0, outputTokens: 1_000_000 }, idle).toString(), '4')
})

test('spot check reads the latest rows and does not ban anyone', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'barrage-spot-'))
  const seen: string[] = []
  const runtime = new Runtime({
    dataDir: dir,
    lockConfig: true,
    config: { ...DEFAULT_CONFIG, ban_policy: '' },
    completer: async (_system, user) => {
      seen.push(user)
      return JSON.stringify([
        { msg_id: '1', verdict: 'BANNED', confidence: 'HIGH', category: 'abuse', reason: '明确侮辱' },
        { msg_id: '2', verdict: 'NOPE', confidence: 'HIGH', category: 'x', reason: '坏的' },
      ])
    },
  })
  runtime.recentDanmu.push(
    { uid: '1', uname: '甲', text: '较早', ts: 1 },
    { uid: '2', uname: '乙', text: '滚', ts: 2 },
    { uid: '3', uname: '丙', text: '你好', ts: 3 },
  )
  try {
    const result = await runtime.spotCheck(2)
    assert.equal(result.ok, true)
    assert.equal(result.sampled, 2)
    assert.deepEqual(
      result.rows.map((row) => row.text),
      ['滚', '你好'],
    )
    assert.equal(result.rows[0]?.verdict, 'BANNED')
    assert.equal(result.rows[0]?.reason, '明确侮辱')
    assert.equal(result.rows[1]?.verdict, '')
    assert.equal(result.usage, null)
    assert.equal(runtime.db.listBanStatuses().length, 0)
    assert.match(seen[0] ?? '', /你好/)
    assert.doesNotMatch(seen[0] ?? '', /较早/)
    const loose = spotRows(
      [{ msgId: '1', uid: '9', uname: '丁', text: '广告' }],
      '说明 [{"msg_id":"1","verdict":"FLAGGED","confidence":"LOW","category":"ad","reason":"导流"}]',
    )
    assert.equal(loose[0]?.verdict, 'FLAGGED')
    assert.equal(loose[0]?.reason, '导流')
  } finally {
    runtime.close()
    rmSync(dir, { recursive: true, force: true })
  }
})

test('host completion returns the usage attached to the finish chunk', async () => {
  const report = await completeWithLlm(
    {
      stream() {
        return (async function* () {
          yield { type: 'text-delta', text: '[]' }
          yield { type: 'finish', reason: { kind: 'stop' }, usage: { inputTokens: 12, outputTokens: 3 } }
        })()
      },
    },
    { ...DEFAULT_CONFIG, provider: 'deepseek', model: 'deepseek-flash' },
    'sys',
    '[]',
    0.2,
  )
  assert.equal(report.text, '[]')
  assert.equal(report.usage?.totalTokens, 15)
  assert.equal(report.model, 'deepseek-flash')
})

test('a run totals each completion and prices it at that moment', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'barrage-run-cost-'))
  const now = Date.parse('2026-11-16T12:00:00Z')
  const runtime = new Runtime({
    dataDir: dir,
    lockConfig: true,
    config: { ...DEFAULT_CONFIG, provider: 'deepseek', model: 'deepseek-flash' },
    now: () => now,
    llm: () => ({
      stream() {
        return (async function* () {
          yield { type: 'text-delta', text: '[]' }
          yield { type: 'finish', reason: { kind: 'stop' }, usage: { inputTokens: 1000, outputTokens: 200, cacheReadTokens: 400 } }
        })()
      },
    }),
  })
  runtime.recentDanmu.push({ uid: '1', uname: '甲', text: '你好', ts: 1 })
  try {
    assert.equal(runtime.snapshot().overview.model, 'deepseek-flash')
    assert.equal(runtime.snapshot().overview.runTokens, 0)
    assert.equal(runtime.snapshot().overview.runCostCny, 0)
    assert.equal(runtime.snapshot().overview.runStartedAt, now)
    runtime.runtimeAction('connect-danmu')
    await runtime.spotCheck(1)
    await runtime.spotCheck(1)
    const usage = { inputTokens: 1000, outputTokens: 200, cacheReadTokens: 400, cacheWriteTokens: 0, totalTokens: 1600 }
    const overview = runtime.snapshot().overview
    assert.equal(overview.runTokens, 3200)
    assert.equal(overview.runCacheHitTokens, 800)
    assert.equal(overview.runPromptTokens, 2800)
    assert.equal(overview.runCalls, 2)
    assert.equal(new Big(overview.runCostCny).toString(), flashCny(usage, now).times(2).toString())
  } finally {
    runtime.close()
    rmSync(dir, { recursive: true, force: true })
  }
})

test('turning the collector off freezes run totals and the rate clock', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'barrage-run-pause-'))
  let now = Date.parse('2026-11-16T12:00:00Z')
  const runtime = new Runtime({
    dataDir: dir,
    lockConfig: true,
    config: { ...DEFAULT_CONFIG, provider: 'deepseek', model: 'deepseek-flash' },
    now: () => now,
    llm: () => ({
      stream() {
        return (async function* () {
          yield { type: 'text-delta', text: '[]' }
          yield { type: 'finish', reason: { kind: 'stop' }, usage: { inputTokens: 1000, outputTokens: 200, cacheReadTokens: 400 } }
        })()
      },
    }),
  })
  runtime.recentDanmu.push({ uid: '1', uname: '甲', text: '你好', ts: 1 })
  try {
    await runtime.spotCheck(1)
    assert.equal(runtime.snapshot().overview.runTokens, 0)
    runtime.runtimeAction('connect-danmu')
    now += 60_000
    await runtime.spotCheck(1)
    const running = runtime.snapshot().overview
    assert.equal(running.runTokens, 1600)
    assert.equal(running.runCalls, 1)
    assert.equal(now - running.runStartedAt, 60_000)
    runtime.danmuPerMin = 12
    runtime.runtimeAction('disconnect-danmu')
    now += 120_000
    await runtime.spotCheck(1)
    const paused = runtime.snapshot().overview
    assert.equal(paused.runTokens, 1600)
    assert.equal(paused.runCalls, 1)
    assert.equal(paused.runCostCny, running.runCostCny)
    assert.equal(now - paused.runStartedAt, 60_000)
    assert.equal(paused.danmuPerMin, 0)
  } finally {
    runtime.close()
    rmSync(dir, { recursive: true, force: true })
  }
})

test('a room instance records each completion in that room server log', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'barrage-room-log-'))
  const runtime = new Runtime({
    dataDir: dir,
    fetchImpl: async (input) => {
      const url = String(input)
      if (url.includes('room_id_by_uid')) return Response.json({ code: 0, data: { room_id: 24662740 } })
      if (url.includes('/card')) return Response.json({ data: { card: { name: 'TomCat' } } })
      return Response.json({ code: 0, data: {} })
    },
    llm: () => ({
      stream() {
        return (async function* () {
          yield { type: 'text-delta', text: '[]' }
          yield {
            type: 'finish',
            reason: { kind: 'stop' },
            usage: { inputTokens: 200, outputTokens: 40, cacheReadTokens: 800, cacheWriteTokens: 0 },
          }
        })()
      },
    }),
  })
  try {
    const saved = await runtime.savePreset({
      name: '日志场',
      anchor_uid: '476967268',
      provider: 'deepseek',
      model: 'deepseek-flash',
    })
    assert.equal(saved.ok, true)
    const created = runtime.createInstance(saved.preset?.id ?? '')
    assert.equal(created.ok, true)
    const worker = runtime.resolve(created.instance?.id ?? '')
    assert.ok(worker)
    worker.recentDanmu.push({ uid: '1', uname: '甲', text: '你好', ts: 1 })
    await worker.spotCheck(1)
    const roomLog = worker.snapshot().logs.join('\n')
    assert.match(roomLog, /prompt=1000/)
    assert.match(roomLog, /output=40/)
    assert.match(roomLog, /cacheHit=800/)
    assert.match(roomLog, /hitRate=80%/)
  } finally {
    runtime.close()
    rmSync(dir, { recursive: true, force: true })
  }
})

test('the stats page estimate uses the same instruction length', () => {
  const source = readFileSync(new URL('../../bili-live-guard-stat-fe/src/spot-cost.ts', import.meta.url), 'utf8')
  assert.match(source, new RegExp(`SPOT_SYSTEM_CHARS = ${SYSTEM_PROMPT.length}`))
  assert.equal(reviewPrompt('尺度').includes('管理员补充的禁言尺度如下'), true)
  assert.match(source, /管理员补充的禁言尺度如下/)
})
