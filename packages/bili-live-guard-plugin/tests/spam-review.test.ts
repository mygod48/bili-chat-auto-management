import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { parseSpamReview } from '../src/analysis/prompt.ts'
import { Runtime } from '../src/dsh/runtime.ts'
import type { IncomingDanmu } from '../src/collector/filter.ts'

function message(id: string, ts: number, text: string): IncomingDanmu {
  return {
    msg_id: id,
    uid: '42',
    uname: '观众',
    text,
    ts,
    isAdmin: false,
    isGuard: false,
    emoticonOnly: false,
  }
}

function runtimeWith(dir: string, completer: () => string, calls: string[], autoBan = false) {
  const runtime = new Runtime({
    dataDir: dir,
    config: { spam_msg_count_threshold: 2, spam_window_seconds: 10, auto_ban_enabled: autoBan, ban_hour: 0 },
    completer: async (_system, user) => {
      calls.push(user)
      return completer()
    },
    fetchImpl: async (input, init) => {
      const href = String(input)
      calls.push(`${href} ${String(init?.body ?? '')}`)
      if (href.includes('get_info')) return Response.json({ code: 0, data: { live_status: 1, live_time: 3 } })
      if (href.includes('AddSilentUser')) return Response.json({ code: 0, message: '0' })
      if (href.includes('send_msg')) return Response.json({ code: 0, message: '0' })
      return Response.json({ code: 0, data: { room_id: 9 } })
    },
  })
  runtime.acceptSync({
    cookies: { SESSDATA: 'sess', bili_jct: 'jct', DedeUserID: '7' },
    room_id: '9',
    anchor_uid: '8',
    login_uid: '7',
    source: 'extension',
    ts: 1,
  })
  runtime.gov = { ...runtime.gov, phase: autoBan ? 'armed' : runtime.gov.phase, selfCheckOk: true, selfCheckAt: runtime.now() }
  return runtime
}

test('an unusable spam review does not count as a pass', () => {
  assert.equal(parseSpamReview('not json').pass, false)
  const passed = parseSpamReview('{"verdict":"BANNED","confidence":"HIGH","category":"spam","reason":"连续辱骂"}')
  assert.equal(passed.pass, true)
  assert.equal(passed.opinion, '连续辱骂')
  const unsure = parseSpamReview('{"verdict":"BANNED","confidence":"MEDIUM","category":"spam","reason":"像在刷"}')
  assert.equal(unsure.pass, false)
  assert.equal(unsure.opinion, '像在刷')
})

test('a passed spam review bans the user and sends a private message', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'guard-spam-pass-'))
  const calls: string[] = []
  const runtime = runtimeWith(
    dir,
    () => '{"verdict":"BANNED","confidence":"HIGH","category":"spam","reason":"连续辱骂刷屏"}',
    calls,
    true,
  )
  try {
    const result = await runtime.handleBatch([
      message('earlier', 0, '之前说过的一句话呀'),
      message('w1', 20, '第一句凑数的话呀'),
      message('w2', 21, '第二句凑数的话呀'),
    ])
    assert.equal(result.status, 200)
    const prompts = calls.filter((item) => item.includes('earlier'))
    assert.equal(prompts.length, 1)
    assert.match(prompts[0] ?? '', /之前说过的一句话呀/)
    assert.match(prompts[0] ?? '', /第一句凑数的话呀/)
    assert.match(prompts[0] ?? '', /第二句凑数的话呀/)
    assert.equal(calls.some((item) => item.includes('AddSilentUser') && item.includes('tuid=42')), true)
    assert.equal(calls.some((item) => item.includes('send_msg') && decodeURIComponent(item).includes('刷屏')), true)
    assert.equal(runtime.db.listAlertDanmu('9').some((item) => item.msgId === 'w2'), false)
    assert.equal(runtime.db.listHandledDanmu('9').some((item) => item.msgId === 'w2'), true)
  } finally {
    runtime.close()
    rmSync(dir, { recursive: true, force: true })
  }
})

test('a passed spam review stays pending while auto ban is off', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'guard-spam-off-'))
  const calls: string[] = []
  const runtime = runtimeWith(
    dir,
    () => '{"verdict":"BANNED","confidence":"HIGH","category":"spam","reason":"连续辱骂刷屏"}',
    calls,
  )
  try {
    await runtime.handleBatch([
      message('earlier', 0, '之前说过的一句话呀'),
      message('w1', 20, '第一句凑数的话呀'),
      message('w2', 21, '第二句凑数的话呀'),
    ])
    assert.equal(calls.some((item) => item.includes('AddSilentUser')), false)
    assert.equal(runtime.db.listBanStatuses().length, 0)
    assert.equal(runtime.snapshot().alertDanmu.some((item) => item.msgId === 'w2'), true)
    assert.equal(runtime.snapshot().bansSession.length, 0)
  } finally {
    runtime.close()
    rmSync(dir, { recursive: true, force: true })
  }
})

test('a failed spam review stays pending with the model opinion', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'guard-spam-hold-'))
  const calls: string[] = []
  const runtime = runtimeWith(
    dir,
    () => '{"verdict":"APPROVED","confidence":"HIGH","category":"chat","reason":"只是在加油"}',
    calls,
  )
  try {
    await runtime.handleBatch([
      message('earlier', 0, '之前说过的一句话呀'),
      message('w1', 20, '第一句凑数的话呀'),
      message('w2', 21, '第二句凑数的话呀'),
    ])
    const pending = runtime.db.listAlertDanmu('9')
    const row = pending.find((item) => item.msgId === 'w2')
    assert.ok(row)
    assert.equal(row?.verdict, 'FLAGGED')
    assert.equal(row?.aiOpinion, '只是在加油')
    assert.equal(calls.some((item) => item.includes('AddSilentUser')), false)
    const before = calls.filter((item) => item.startsWith('[')).length
    await runtime.handleBatch([message('w3', 22, '第三句还在刷呀'), message('w4', 23, '第四句还在刷呀')])
    const after = calls.filter((item) => item.startsWith('[')).length
    assert.equal(after, before)
    assert.equal(runtime.db.listAlertDanmu('9').filter((item) => item.uid === '42').length, 1)
  } finally {
    runtime.close()
    rmSync(dir, { recursive: true, force: true })
  }
})

test('fixed red packet text is shown to the collector path but not sent for review', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'guard-spam-fixed-'))
  const calls: string[] = []
  const runtime = runtimeWith(dir, () => {
    throw new Error('model should not run')
  }, calls)
  try {
    const result = await runtime.handleBatch(
      [0, 1, 2, 3, 4].map((ts) => message(`red${ts}`, ts, '老板大气！点点红包抽礼物！')),
    )
    assert.equal(result.status, 200)
    assert.equal(runtime.db.listAlertDanmu('9').length, 0)
    assert.equal(calls.some((item) => item.startsWith('[')), false)
  } finally {
    runtime.close()
    rmSync(dir, { recursive: true, force: true })
  }
})
