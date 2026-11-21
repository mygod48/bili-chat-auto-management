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

test('presets keep every setting except the stats link and instances get their own ids', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'guard-presets-'))
  const runtime = new Runtime({ dataDir: dir, fetchImpl: mockFetch() })
  try {
    assert.equal(runtime.danmuEnabled, false)
    const missing = await runtime.savePreset({ name: '   ' })
    assert.equal(missing.ok, false)

    const saved = await runtime.savePreset({
      name: '晚间场',
      anchor_uid: 42,
      spam_window_seconds: 12,
      spam_msg_count_threshold: 6,
      anchor_profile: '健身直播，观众爱开玩笑',
      ban_policy: '补充尺度',
      auto_ban_enabled: true,
      whitelist_uids: [7],
      open_stats: 'http://127.0.0.1:7001/',
    })
    assert.equal(saved.ok, true)
    assert.equal(saved.preset?.name, '晚间场')
    assert.equal(saved.preset?.roomId, '321')
    assert.equal(saved.preset?.anchorName, '阿测试')
    assert.equal(saved.preset?.config.anchor_uid, '42')
    assert.equal(saved.preset?.config.anchor_profile, '健身直播，观众爱开玩笑')
    assert.equal(saved.preset?.config.spam_window_seconds, 12)
    assert.equal(saved.preset?.config.auto_ban_enabled, true)
    assert.deepEqual(saved.preset?.config.whitelist_uids, ['7'])
    assert.equal('open_stats' in (saved.preset?.config ?? {}), false)

    const duplicate = await runtime.savePreset({ name: '晚间场', anchor_uid: 42 })
    assert.equal(duplicate.ok, false)

    const renamed = await runtime.savePreset({ id: saved.preset?.id, name: '日间场', anchor_uid: 42, ban_policy: '补充尺度' })
    assert.equal(renamed.ok, true)
    assert.equal(renamed.preset?.roomId, '321')
    assert.equal(runtime.listPresets()[0]?.name, '日间场')

    const first = runtime.createInstance(saved.preset?.id ?? '')
    const second = runtime.createInstance(saved.preset?.id ?? '')
    assert.equal(first.ok, true)
    assert.equal(second.ok, true)
    assert.notEqual(first.instance?.id, second.instance?.id)
    assert.equal(first.instance?.presetName, '日间场')
    assert.equal(first.instance?.roomId, '321')
    assert.equal(first.instance?.anchorName, '阿测试')

    const blocked = runtime.deletePreset(saved.preset?.id ?? '')
    assert.equal(blocked.ok, false)

    const worker = runtime.resolve(first.instance?.id ?? '')
    assert.ok(worker)
    assert.equal(worker.danmuEnabled, false)
    worker.db.insertRaw({
      msgId: 'm1',
      roomId: '321',
      liveKey: '321:live',
      uid: '9',
      uname: '观众',
      text: '骂人',
      ts: 1,
      receivedAt: 1,
      flags: {},
      verdict: 'FLAGGED',
      confidence: 'HIGH',
      category: 'abuse',
      source: 'model',
      reason: '待处理',
      batchId: 0,
    })
    assert.ok((runtime.listInstances().find((item) => item.id === first.instance?.id)?.attentionId ?? 0) > 0)

    assert.equal(runtime.deleteInstance(first.instance?.id ?? '').ok, true)
    assert.equal(runtime.deleteInstance(second.instance?.id ?? '').ok, true)
    assert.equal(runtime.deletePreset(saved.preset?.id ?? '').ok, true)
    assert.equal(runtime.listPresets().length, 0)
    assert.equal(runtime.listInstances().length, 0)
  } finally {
    runtime.close()
    rmSync(dir, { recursive: true, force: true })
  }
})
