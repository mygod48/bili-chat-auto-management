import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { Runtime } from '../src/dsh/runtime.ts'

function curl(args: string[]): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn('curl.exe', args, { stdio: ['ignore', 'pipe', 'pipe'] })
    const out: Buffer[] = []
    const err: Buffer[] = []
    child.stdout.on('data', (chunk: Buffer) => out.push(chunk))
    child.stderr.on('data', (chunk: Buffer) => err.push(chunk))
    child.on('error', reject)
    child.on('close', (code) => {
      resolve({ code: code ?? 1, stdout: Buffer.concat(out).toString('utf8'), stderr: Buffer.concat(err).toString('utf8') })
    })
  })
}

test('a dry-run batch leaves the banned danmaku pending and does not call the ban endpoint', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'barrage-dry-'))
  const calls: string[] = []
  const runtime = new Runtime({
    dataDir: dir,
    config: { auto_ban_enabled: false },
    completer: async () =>
      JSON.stringify([{ msg_id: 'm1', verdict: 'BANNED', confidence: 'HIGH', category: 'abuse', reason: '明确侮辱' }]),
    fetchImpl: async (input) => {
      const href = String(input)
      calls.push(href)
      if (href.includes('AddSilentUser')) throw new Error('ban endpoint was called')
      if (href.includes('get_info')) return Response.json({ code: 0, data: { live_status: 1, live_time: 9 } })
      if (href.includes('room_id_by_uid')) return Response.json({ code: 0, data: { room_id: 5440 } })
      return Response.json({ code: 0, data: {} })
    },
  })
  try {
    const port = await runtime.listen([0])
    assert.ok(port)
    const syncFile = path.join(dir, 'sync.json')
    const batchFile = path.join(dir, 'batch.json')
    writeFileSync(
      syncFile,
      JSON.stringify({
        cookies: { SESSDATA: 'sess', bili_jct: 'jct-value', DedeUserID: '7' },
        room_id: 5440,
        anchor_uid: 9,
        login_uid: 7,
        source: 'extension',
        ts: 1,
      }),
    )
    writeFileSync(
      batchFile,
      JSON.stringify({
        messages: [
          {
            msg_id: 'm1',
            uid: 99,
            uname: 'viewer',
            text: '你好世界',
            ts: 1,
            is_admin: false,
            is_guard: false,
          },
        ],
      }),
    )
    const sync = await curl([
      '-s',
      '-X',
      'POST',
      `http://127.0.0.1:${port}/api/v1/session/sync`,
      '-H',
      'content-type: application/json',
      '-H',
      'X-Plugin-Token: jct-value',
      '--data-binary',
      `@${syncFile}`,
    ])
    assert.equal(sync.code, 0, sync.stderr)
    assert.equal(sync.stdout, '{"ok":true,"message":"synced"}')
    const batch = await curl([
      '-s',
      '-X',
      'POST',
      `http://127.0.0.1:${port}/api/v1/barrage/batch`,
      '-H',
      'content-type: application/json',
      '-H',
      'X-Plugin-Token: jct-value',
      '--data-binary',
      `@${batchFile}`,
    ])
    assert.equal(batch.code, 0, batch.stderr)
    assert.equal(batch.stdout, '{"ok":true,"message":"stored"}')
    assert.equal(runtime.db.listBanStatuses().length, 0)
    const snap = runtime.snapshot()
    assert.equal(snap.bansSession.length, 0)
    assert.equal(snap.alertDanmu.some((item) => item.msgId === 'm1' && item.verdict === 'BANNED'), true)
    assert.equal(snap.handledDanmu.some((item) => item.msgId === 'm1'), false)
    assert.equal(calls.some((href) => href.includes('AddSilentUser')), false)
  } finally {
    runtime.close()
    rmSync(dir, { recursive: true, force: true })
  }
})
