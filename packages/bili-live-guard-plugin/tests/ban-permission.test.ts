import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { Runtime } from '../src/dsh/runtime.ts'

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

test('auto ban shows denied until the account is anchor or room admin', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'guard-perm-'))
  let adminRows: unknown[] = []
  const runtime = new Runtime({
    dataDir: dir,
    fetchImpl: async (input) => {
      const href = String(input)
      if (href.includes('/x/web-interface/nav')) return Response.json({ code: 0, data: { isLogin: true, mid: 7 } })
      if (href.includes('roomAdmin')) return Response.json({ code: 0, data: adminRows })
      return Response.json({ code: 0, data: {} })
    },
  })
  try {
    runtime.acceptSync({
      cookies: { SESSDATA: 'sess', bili_jct: 'jct', DedeUserID: '7' },
      room_id: '9',
      anchor_uid: '8',
      login_uid: '7',
      source: 'extension',
      ts: 1,
    })
    assert.equal(runtime.runtimeAction('enable-auto-ban').ok, true)
    let denied = ''
    for (let i = 0; i < 40; i += 1) {
      denied = runtime.snapshot().overview.banPermission
      if (denied === 'denied') break
      await wait(25)
    }
    assert.equal(denied, 'denied')
    adminRows = [{ roomid: 9 }]
    assert.equal(runtime.runtimeAction('recheck-ban-permission').ok, true)
    let allowed = ''
    for (let i = 0; i < 40; i += 1) {
      allowed = runtime.snapshot().overview.banPermission
      if (allowed === 'ok') break
      await wait(25)
    }
    assert.equal(allowed, 'ok')
    assert.equal(runtime.runtimeAction('disable-auto-ban').ok, true)
    assert.equal(runtime.snapshot().overview.banPermission, 'unknown')
    assert.equal(runtime.runtimeAction('recheck-ban-permission').ok, false)
  } finally {
    runtime.close()
    rmSync(dir, { recursive: true, force: true })
  }
})
