import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { parseDanmu } from '../src/collector/danmu.ts'
import { Runtime } from '../src/dsh/runtime.ts'

function payload(medal: unknown, extraMedal?: number): unknown {
  const extra = JSON.stringify({
    id_str: 'mid-1',
    user: extraMedal === undefined ? {} : { medal: { level: extraMedal } },
  })
  return {
    cmd: 'DANMU_MSG',
    info: [
      [0, 1, 25, 16777215, 1_700_000_000_000, 0, 0, '', 0, 0, 0, '', 0, '{}', '{}', { extra }],
      '你好',
      [42, '观众', 0],
      medal,
      [],
      [],
      0,
      0,
    ],
  }
}

test('fan medal level comes from the medal row, then the extra user', () => {
  assert.equal(parseDanmu(payload([21, '牌', '主播', 1]))?.medalLevel, 21)
  assert.equal(parseDanmu(payload([]))?.medalLevel, undefined)
  assert.equal(parseDanmu(payload([0, '', '', 0]))?.medalLevel, undefined)
  assert.equal(parseDanmu(payload([], 16))?.medalLevel, 16)
  assert.equal(parseDanmu(payload([41, '牌', '主播', 1], 8))?.medalLevel, 8)
})

test('banning from a danmu sends that text and drafts a banned line', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'guard-danmu-ban-'))
  const bodies: string[] = []
  const runtime = new Runtime({
    dataDir: dir,
    completer: async (system) => (system.includes('短规则') ? '骂人记为高风险' : ''),
    fetchImpl: async (input, init) => {
      const href = String(input)
      if (href.includes('AddSilentUser')) {
        bodies.push(String(init?.body ?? ''))
        return Response.json({ code: 0, message: 'ok' })
      }
      if (href.includes('get_info')) return Response.json({ code: 0, data: { live_status: 1, live_time: 9 } })
      if (href.includes('room_id_by_uid')) return Response.json({ code: 0, data: { room_id: 5440 } })
      return Response.json({ code: 0, data: {} })
    },
  })
  try {
    runtime.acceptSync({
      cookies: { SESSDATA: 'sess', bili_jct: 'jct', DedeUserID: '7' },
      room_id: '5440',
      anchor_uid: '9',
      login_uid: '7',
      source: 'extension',
      ts: 1,
    })
    const result = await runtime.banDanmu('88', '观众', '骂人', { kind: 'hours', hours: 2 })
    assert.equal(result.ok, true)
    assert.equal(result.draft, '骂人记为高风险')
    assert.match(bodies[0] ?? '', /tuid=88/)
    assert.match(bodies[0] ?? '', /hour=2/)
    assert.match(bodies[0] ?? '', /type=1/)
    const saved = runtime.db.listBans({})
    assert.equal(saved[0]?.uid, '88')
    assert.equal(saved[0]?.uname, '观众')
    assert.equal(saved[0]?.text, '骂人')
  } finally {
    runtime.close()
    rmSync(dir, { recursive: true, force: true })
  }
})
