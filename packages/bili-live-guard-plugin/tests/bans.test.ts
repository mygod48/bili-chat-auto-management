import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { BarrageDb } from '../src/analysis/db.ts'
import { handlingModeLabel, handlingResultLabel, handlingResultOf } from '../src/analysis/handling.ts'
import { Runtime } from '../src/dsh/runtime.ts'
import type { IncomingDanmu } from '../src/collector/filter.ts'

test('ban lists keep the danmaku text and the stored reason', () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'guard-bans-'))
  const db = new BarrageDb(path.join(dir, 'records.sqlite'))
  try {
    db.insertRaw({
      msgId: 'm1',
      roomId: '9',
      liveKey: '9:live',
      uid: '42',
      uname: 'alice',
      text: 'hello there',
      ts: 1,
      receivedAt: 1_000,
      flags: {},
      verdict: 'BANNED',
      confidence: 'HIGH',
      category: 'spam',
      source: 'model',
      reason: 'row reason',
      batchId: 0,
      autoSettled: true,
    })
    const verdictId = db.insertVerdict({
      liveKey: '9:live',
      roomId: '9',
      uid: '42',
      windowStart: 1,
      windowEnd: 2,
      verdict: 'BANNED',
      confidence: 'HIGH',
      category: 'spam',
      source: 'model',
      reason: '刷屏',
      msgIds: ['m1'],
      createdAt: 2_000,
    })
    db.insertBan({ liveKey: '9:live', uid: '42', verdictId, status: 'suppressed', detail: '', createdAt: 2_000 })
    db.insertBan({ liveKey: '8:other', uid: '7', verdictId, status: 'ok', detail: '', createdAt: 3_000 })
    db.insertRaw({
      msgId: 'm-late',
      roomId: '9',
      liveKey: '9:live',
      uid: '42',
      uname: 'alice',
      text: '最后一条',
      ts: 4,
      receivedAt: 1_200,
      flags: {},
      verdict: 'APPROVED',
      confidence: 'HIGH',
      category: 'chat',
      source: 'model',
      reason: '普通',
      batchId: 0,
    })
    const session = db.listBans({ liveKey: '9:live' })
    assert.equal(session.length, 1)
    assert.equal(session[0]?.uname, 'alice')
    assert.equal(session[0]?.text, 'hello there')
    assert.equal(session[0]?.reason, '刷屏')
    assert.equal(db.countSessionBans('9:live'), 1)
    assert.equal(db.listBans({ roomId: '9' }).length, 2)
    assert.equal(db.listAlertDanmu('9').some((item) => item.verdict === 'BANNED'), false)
    assert.equal(db.listHandledDanmu('9').some((item) => item.msgId === 'm1'), true)
    db.insertRaw({
      msgId: 'm2',
      roomId: '9',
      liveKey: '9:live',
      uid: '99',
      uname: 'bob',
      text: '异常弹幕',
      ts: 3,
      receivedAt: 1_500,
      flags: {},
      verdict: 'BANNED',
      confidence: 'HIGH',
      category: 'abuse',
      source: 'model',
      reason: '骂人',
      batchId: 0,
    })
    db.insertRaw({
      msgId: 'm3',
      roomId: '9',
      liveKey: '9:live',
      uid: '99',
      uname: 'bob',
      text: '最后一条',
      ts: 5,
      receivedAt: 1_600,
      flags: {},
      verdict: 'APPROVED',
      confidence: 'HIGH',
      category: 'chat',
      source: 'model',
      reason: '普通',
      batchId: 0,
    })
    const open = db.latestOpenAlert('9', '99')
    assert.equal(open?.text, '异常弹幕')
    assert.equal(open?.reason, '骂人')
    db.insertBan({
      liveKey: '9:live',
      uid: '99',
      verdictId: null,
      status: 'ok',
      detail: '',
      createdAt: 4_000,
      text: open?.text,
      reason: open?.reason,
      uname: open?.uname,
      msgId: open?.msgId,
    })
    db.markOpenAlerts('9', '99', 'manual', handlingResultOf({ kind: 'hours', hours: 48 }))
    const manual = db.listBans({ liveKey: '9:live' }).find((item) => item.uid === '99')
    assert.equal(manual?.uname, 'bob')
    assert.equal(manual?.text, '异常弹幕')
    assert.equal(manual?.reason, '骂人')
    assert.equal(db.listAlertDanmu('9').some((item) => item.uid === '99'), false)
    const handled = db.listHandledDanmu('9').find((item) => item.msgId === 'm2')
    assert.equal(handled?.handling, 'manual')
    assert.equal(handlingModeLabel(handled?.handling ?? ''), '手动处理')
    assert.equal(handlingResultLabel(handled?.handlingResult ?? ''), '封禁2天')
    assert.equal(handlingResultLabel('session'), '本场封禁')
    assert.equal(handlingResultLabel('permanent'), '永久封禁')
    assert.equal(handlingResultLabel('ignore'), '忽略')
    assert.equal(handlingResultLabel('hours:3'), '封禁3小时')
    assert.equal(db.ignoreAlert('9', 'm1'), true)
    assert.equal(db.listAlertDanmu('9').some((item) => item.msgId === 'm1'), false)
    assert.equal(db.countRecentRaw('9', 500), 4)
    assert.equal(db.countRecentRaw('9', 2_000), 0)
    for (let index = 0; index < 12; index += 1) {
      db.insertRaw({
        msgId: `p${index}`,
        roomId: '9',
        liveKey: '9:live',
        uid: '7',
        uname: 'cara',
        text: `line ${index}`,
        ts: 10 + index,
        receivedAt: 3_000 + index,
        flags: {},
        verdict: index === 11 ? 'FLAGGED' : 'APPROVED',
        confidence: index === 11 ? 'LOW' : 'HIGH',
        category: 'chat',
        source: 'model',
        reason: '',
        batchId: 0,
      })
    }
    const flagged = db.listAlertDanmu('9').find((item) => item.msgId === 'p11')
    assert.equal(flagged?.prior.length, 10)
    assert.equal(flagged?.prior[0]?.text, 'line 1')
    assert.equal(flagged?.prior[9]?.text, 'line 10')
    assert.equal(flagged?.prior.some((item) => item.text === 'line 11'), false)
    db.insertBan({
      liveKey: '9:live',
      uid: '7',
      verdictId: null,
      status: 'ok',
      detail: '',
      createdAt: 5_000,
      text: 'line 11',
      reason: '',
      uname: 'cara',
      msgId: 'p11',
    })
    const remembered = db.listBans({ liveKey: '9:live' }).find((item) => item.msgId === 'p11')
    assert.equal(remembered?.prior[0]?.text, 'line 1')
    assert.equal(db.latestPrior('9', '7', 'line 11')[9]?.text, 'line 10')
  } finally {
    db.close()
    rmSync(dir, { recursive: true, force: true })
  }
})

test('a danmaku already in a list stays there when auto ban is turned on', () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'guard-alert-sticky-'))
  const db = new BarrageDb(path.join(dir, 'records.sqlite'))
  const raw = (msgId: string, verdict: string, category: string, source: string, autoSettled = false) => {
    db.insertRaw({
      msgId,
      roomId: '9',
      liveKey: '9:live',
      uid: '42',
      uname: 'alice',
      text: msgId,
      ts: 1,
      receivedAt: 1_000,
      flags: {},
      verdict,
      confidence: 'HIGH',
      category,
      source,
      reason: '告警',
      batchId: 0,
      autoSettled,
    })
  }
  try {
    raw('pending-banned', 'BANNED', 'abuse', 'model')
    raw('pending-flagged', 'FLAGGED', 'ads', 'model')
    raw('pending-spam', 'BANNED', 'spam', 'local_rule')
    raw('settled-banned', 'BANNED', 'abuse', 'model', true)
    assert.equal(db.listAlertDanmu('9').some((item) => item.msgId === 'pending-banned'), true)
    assert.equal(db.listAlertDanmu('9').some((item) => item.msgId === 'pending-flagged'), true)
    assert.equal(db.listAlertDanmu('9').some((item) => item.msgId === 'pending-spam'), true)
    assert.equal(db.listAlertDanmu('9').some((item) => item.msgId === 'settled-banned'), false)
    assert.equal(db.listHandledDanmu('9').some((item) => item.msgId === 'pending-banned'), false)
    assert.equal(db.listHandledDanmu('9').some((item) => item.msgId === 'pending-flagged'), false)
    assert.equal(db.listHandledDanmu('9').some((item) => item.msgId === 'pending-spam'), false)
    assert.equal(db.listHandledDanmu('9').some((item) => item.msgId === 'settled-banned'), true)
  } finally {
    db.close()
    rmSync(dir, { recursive: true, force: true })
  }
})

test('local spam stays pending unless it was stored with auto ban and live-only detection on', () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'guard-spam-alert-'))
  const db = new BarrageDb(path.join(dir, 'records.sqlite'))
  const raw = (msgId: string, category: string, source: string, autoSettled: boolean) => {
    db.insertRaw({
      msgId,
      roomId: '9',
      liveKey: '9:live',
      uid: '42',
      uname: 'alice',
      text: msgId,
      ts: 1,
      receivedAt: 1_000,
      flags: { spam: category === 'spam' },
      verdict: 'BANNED',
      confidence: 'HIGH',
      category,
      source,
      reason: '刷屏',
      batchId: 0,
      autoSettled,
    })
  }
  try {
    raw('spam-local', 'spam', 'local_rule', false)
    raw('spam-model', 'spam', 'model', true)
    raw('spam-live', 'spam', 'local_rule', true)
    assert.equal(db.listAlertDanmu('9').some((item) => item.msgId === 'spam-local'), true)
    assert.equal(db.listHandledDanmu('9').some((item) => item.msgId === 'spam-local'), false)
    assert.equal(db.listAlertDanmu('9').some((item) => item.msgId === 'spam-model'), false)
    assert.equal(db.listHandledDanmu('9').some((item) => item.msgId === 'spam-model'), true)
    assert.equal(db.listAlertDanmu('9').some((item) => item.msgId === 'spam-live'), false)
    assert.equal(db.listHandledDanmu('9').some((item) => item.msgId === 'spam-live'), true)
    db.markMessages(['spam-local'], 'manual', 'ignore')
    assert.equal(db.listAlertDanmu('9').some((item) => item.msgId === 'spam-local'), false)
    assert.equal(db.listHandledDanmu('9').some((item) => item.msgId === 'spam-local'), true)
  } finally {
    db.close()
    rmSync(dir, { recursive: true, force: true })
  }
})

test('opening auto ban keeps earlier alerts pending and settles only later bans', async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'guard-alert-toggle-'))
  const message = (id: string): IncomingDanmu => ({
    msg_id: id,
    uid: '42',
    uname: 'alice',
    text: `需要模型看的话 ${id}`,
    ts: 1,
    isAdmin: false,
    isGuard: false,
    emoticonOnly: false,
  })
  const runtime = new Runtime({
    dataDir: dir,
    config: { auto_ban_enabled: false, ban_hour: 0 },
    completer: async (_system, user) => {
      const msgId = user.includes('m2') ? 'm2' : 'm1'
      return JSON.stringify([{ msg_id: msgId, verdict: 'BANNED', confidence: 'HIGH', category: 'abuse', reason: '明确侮辱' }])
    },
    fetchImpl: async () => Response.json({ code: 0, data: { live_status: 1, live_time: 3 } }),
  })
  runtime.acceptSync({
    cookies: { SESSDATA: 'sess', bili_jct: 'jct', DedeUserID: '7' },
    room_id: '9',
    anchor_uid: '8',
    login_uid: '7',
    source: 'extension',
    ts: 1,
  })
  try {
    await runtime.handleBatch([message('m1')])
    const before = runtime.snapshot()
    assert.equal(before.alertDanmu.some((item) => item.msgId === 'm1'), true)
    assert.equal(before.handledDanmu.some((item) => item.msgId === 'm1'), false)
    runtime.updateConfig({ auto_ban_enabled: true, ban_hour: 1 })
    const toggled = runtime.snapshot()
    assert.equal(toggled.alertDanmu.some((item) => item.msgId === 'm1'), true)
    assert.equal(toggled.handledDanmu.some((item) => item.msgId === 'm1'), false)
    await runtime.handleBatch([message('m2')])
    const after = runtime.snapshot()
    assert.equal(after.alertDanmu.some((item) => item.msgId === 'm1'), true)
    assert.equal(after.handledDanmu.some((item) => item.msgId === 'm1'), false)
    assert.equal(after.alertDanmu.some((item) => item.msgId === 'm2'), false)
    assert.equal(after.handledDanmu.some((item) => item.msgId === 'm2' && item.handling === 'auto'), true)
  } finally {
    runtime.close()
    rmSync(dir, { recursive: true, force: true })
  }
})
