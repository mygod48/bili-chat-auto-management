import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { BarrageDb } from '../src/analysis/db.ts'

test('ban lists keep the danmaku text and the stored reason', () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'guard-bans-'))
  const db = new BarrageDb(path.join(dir, 'records.sqlite'))
  try {
    db.insertRaw({
      msgId: 'm1',
      roomId: 9,
      liveKey: '9:live',
      uid: 42,
      uname: 'alice',
      text: 'hello there',
      ts: 1,
      receivedAt: 1_000,
      flags: {},
      verdict: 'REMOVED',
      confidence: 'HIGH',
      category: 'spam',
      source: 'model',
      reason: 'row reason',
      batchId: 0,
    })
    const verdictId = db.insertVerdict({
      liveKey: '9:live',
      roomId: 9,
      uid: 42,
      windowStart: 1,
      windowEnd: 2,
      verdict: 'REMOVED',
      confidence: 'HIGH',
      category: 'spam',
      source: 'model',
      reason: '刷屏',
      msgIds: ['m1'],
      createdAt: 2_000,
    })
    db.insertBan({ liveKey: '9:live', uid: 42, verdictId, status: 'suppressed', detail: '', createdAt: 2_000 })
    db.insertBan({ liveKey: '8:other', uid: 7, verdictId, status: 'ok', detail: '', createdAt: 3_000 })
    const session = db.listBans({ liveKey: '9:live' })
    assert.equal(session.length, 1)
    assert.equal(session[0]?.uname, 'alice')
    assert.equal(session[0]?.text, 'hello there')
    assert.equal(session[0]?.reason, '刷屏')
    assert.equal(db.countSessionBans('9:live'), 1)
    assert.equal(db.listBans({ roomId: 9 }).length, 2)
    assert.equal(db.listAlertDanmu(9)[0]?.verdict, 'REMOVED')
    db.insertRaw({
      msgId: 'm2',
      roomId: 9,
      liveKey: '9:live',
      uid: 99,
      uname: 'bob',
      text: 'manual target',
      ts: 3,
      receivedAt: 1_500,
      flags: {},
      verdict: null,
      confidence: null,
      category: null,
      source: null,
      reason: null,
      batchId: 0,
    })
    db.insertBan({ liveKey: '9:live', uid: 99, verdictId: null, status: 'ok', detail: '', createdAt: 4_000 })
    const manual = db.listBans({ liveKey: '9:live' }).find((item) => item.uid === 99)
    assert.equal(manual?.uname, 'bob')
    assert.equal(manual?.text, 'manual target')
    assert.equal(db.countRecentRaw(9, 500), 2)
    assert.equal(db.countRecentRaw(9, 2_000), 0)
  } finally {
    db.close()
    rmSync(dir, { recursive: true, force: true })
  }
})
