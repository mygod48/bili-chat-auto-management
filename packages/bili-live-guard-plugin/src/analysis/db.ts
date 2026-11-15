import { chmodSync, mkdirSync } from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import type { GovSnapshot } from './governance.ts'
import type { GuardConfig } from '../dsh/config.ts'

const WEEK_MS = 7 * 24 * 60 * 60 * 1000

export interface StoredVerdict {
  id: number
  liveKey: string
  uid: number
  verdict: string
  confidence: string
  category: string
  source: string
  reason: string
  msgIds: string
  createdAt: number
}

export interface AlertDanmu {
  ts: number
  uid: number
  uname: string
  text: string
  verdict: string
  confidence: string
  reason: string
}

export interface BanRecord {
  createdAt: number
  uid: number
  uname: string
  text: string
  reason: string
  liveKey: string
  roomId: number
}

export interface StoredAlert {
  id: number
  level: string
  code: string
  message: string
  createdAt: number
}

function lockDown(file: string): void {
  try {
    chmodSync(file, 0o600)
  } catch {
    /* windows may ignore the mode */
  }
}

export class BarrageDb {
  readonly db: DatabaseSync

  constructor(file: string) {
    mkdirSync(path.dirname(file), { recursive: true })
    this.db = new DatabaseSync(file)
    this.db.exec('PRAGMA journal_mode = WAL')
    this.db.exec('PRAGMA busy_timeout = 2000')
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS raw_messages (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        msg_id TEXT NOT NULL UNIQUE,
        room_id INTEGER NOT NULL,
        live_key TEXT NOT NULL,
        uid INTEGER NOT NULL,
        uname TEXT NOT NULL DEFAULT '',
        text TEXT NOT NULL,
        ts REAL NOT NULL,
        received_at INTEGER NOT NULL,
        local_flags TEXT NOT NULL DEFAULT '{}',
        verdict TEXT,
        confidence TEXT,
        category TEXT,
        source TEXT,
        reason TEXT,
        batch_id INTEGER
      );
      CREATE INDEX IF NOT EXISTS raw_messages_uid ON raw_messages(uid);
      CREATE INDEX IF NOT EXISTS raw_messages_received ON raw_messages(received_at);
      CREATE TABLE IF NOT EXISTS user_verdicts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        live_key TEXT NOT NULL,
        room_id INTEGER NOT NULL,
        uid INTEGER NOT NULL,
        window_start REAL NOT NULL,
        window_end REAL NOT NULL,
        verdict TEXT NOT NULL,
        confidence TEXT NOT NULL,
        category TEXT NOT NULL,
        reason TEXT NOT NULL,
        source TEXT NOT NULL,
        msg_ids TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS user_verdicts_uid ON user_verdicts(uid);
      CREATE INDEX IF NOT EXISTS user_verdicts_live ON user_verdicts(live_key);
      CREATE TABLE IF NOT EXISTS batches (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        live_key TEXT NOT NULL,
        status TEXT NOT NULL,
        excerpt TEXT NOT NULL DEFAULT '',
        created_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS ban_attempts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        live_key TEXT NOT NULL,
        uid INTEGER NOT NULL,
        verdict_id INTEGER,
        status TEXT NOT NULL,
        detail TEXT NOT NULL DEFAULT '',
        created_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS runtime_state (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS alerts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        level TEXT NOT NULL,
        code TEXT NOT NULL,
        message TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );
    `)
    lockDown(file)
  }

  close(): void {
    this.db.close()
  }

  purgeRaw(nowMs: number): void {
    this.db.prepare('DELETE FROM raw_messages WHERE received_at < ?').run(nowMs - WEEK_MS)
  }

  getState(key: string): string | null {
    const row = this.db.prepare('SELECT value FROM runtime_state WHERE key = ?').get(key) as
      | { value: string }
      | undefined
    return row?.value ?? null
  }

  setState(key: string, value: string): void {
    this.db.prepare('INSERT INTO runtime_state (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, value)
  }

  loadConfig(): GuardConfig | null {
    const raw = this.getState('config')
    if (!raw) return null
    try {
      return JSON.parse(raw) as GuardConfig
    } catch {
      return null
    }
  }

  saveConfig(config: GuardConfig): void {
    this.setState('config', JSON.stringify(config))
  }

  loadGov(): GovSnapshot | null {
    const raw = this.getState('governance')
    if (!raw) return null
    try {
      return JSON.parse(raw) as GovSnapshot
    } catch {
      return null
    }
  }

  saveGov(snapshot: GovSnapshot): void {
    this.setState('governance', JSON.stringify(snapshot))
  }

  addAlert(level: string, code: string, message: string, nowMs: number): void {
    this.db.prepare('INSERT INTO alerts (level, code, message, created_at) VALUES (?, ?, ?, ?)').run(level, code, message, nowMs)
  }

  listAlerts(limit = 20): StoredAlert[] {
    const rows = this.db
      .prepare('SELECT id, level, code, message, created_at AS createdAt FROM alerts ORDER BY id DESC LIMIT ?')
      .all(limit) as unknown as StoredAlert[]
    return rows
  }

  insertBatch(liveKey: string, status: string, excerpt: string, nowMs: number): number {
    const result = this.db
      .prepare('INSERT INTO batches (live_key, status, excerpt, created_at) VALUES (?, ?, ?, ?)')
      .run(liveKey, status, excerpt, nowMs)
    return Number(result.lastInsertRowid)
  }

  insertRaw(input: {
    msgId: string
    roomId: number
    liveKey: string
    uid: number
    uname: string
    text: string
    ts: number
    receivedAt: number
    flags: unknown
    verdict: string | null
    confidence: string | null
    category: string | null
    source: string | null
    reason: string | null
    batchId: number
  }): void {
    this.db
      .prepare(
        `INSERT OR IGNORE INTO raw_messages
        (msg_id, room_id, live_key, uid, uname, text, ts, received_at, local_flags, verdict, confidence, category, source, reason, batch_id)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        input.msgId,
        input.roomId,
        input.liveKey,
        input.uid,
        input.uname,
        input.text,
        input.ts,
        input.receivedAt,
        JSON.stringify(input.flags),
        input.verdict,
        input.confidence,
        input.category,
        input.source,
        input.reason,
        input.batchId,
      )
  }

  insertVerdict(input: {
    liveKey: string
    roomId: number
    uid: number
    windowStart: number
    windowEnd: number
    verdict: string
    confidence: string
    category: string
    reason: string
    source: string
    msgIds: string[]
    createdAt: number
  }): number {
    const result = this.db
      .prepare(
        `INSERT INTO user_verdicts
        (live_key, room_id, uid, window_start, window_end, verdict, confidence, category, reason, source, msg_ids, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        input.liveKey,
        input.roomId,
        input.uid,
        input.windowStart,
        input.windowEnd,
        input.verdict,
        input.confidence,
        input.category,
        input.reason,
        input.source,
        JSON.stringify(input.msgIds),
        input.createdAt,
      )
    return Number(result.lastInsertRowid)
  }

  insertBan(input: {
    liveKey: string
    uid: number
    verdictId: number | null
    status: string
    detail: string
    createdAt: number
  }): void {
    this.db
      .prepare(
        'INSERT INTO ban_attempts (live_key, uid, verdict_id, status, detail, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      )
      .run(input.liveKey, input.uid, input.verdictId, input.status, input.detail, input.createdAt)
  }

  listBanStatuses(): string[] {
    const rows = this.db.prepare('SELECT status FROM ban_attempts ORDER BY id').all() as Array<{ status: string }>
    return rows.map((row) => row.status)
  }

  counts(): { raw: number; verdicts: number; suppressed: number; sent: number } {
    const raw = this.db.prepare('SELECT COUNT(*) AS n FROM raw_messages').get() as { n: number }
    const verdicts = this.db.prepare('SELECT COUNT(*) AS n FROM user_verdicts').get() as { n: number }
    const suppressed = this.db.prepare("SELECT COUNT(*) AS n FROM ban_attempts WHERE status = 'suppressed'").get() as { n: number }
    const sent = this.db
      .prepare("SELECT COUNT(*) AS n FROM ban_attempts WHERE status NOT IN ('suppressed', 'blocked_permanent', 'circuit', 'rate_limited', 'self_check', 'skip')")
      .get() as { n: number }
    return { raw: raw.n, verdicts: verdicts.n, suppressed: suppressed.n, sent: sent.n }
  }

  removedHighUsers(): Array<{ uid: number; removedHigh: number; verdicts: number }> {
    return this.db
      .prepare(
        `SELECT uid,
          SUM(CASE WHEN verdict = 'REMOVED' AND confidence = 'HIGH' THEN 1 ELSE 0 END) AS removedHigh,
          COUNT(*) AS verdicts
        FROM user_verdicts
        GROUP BY uid
        ORDER BY (removedHigh > 0) DESC, removedHigh DESC, uid ASC
        LIMIT 30`,
      )
      .all() as Array<{ uid: number; removedHigh: number; verdicts: number }>
  }

  ratioUsers(): Array<{ uid: number; ratio: number; messages: number; flagged: number }> {
    return this.db
      .prepare(
        `SELECT uid,
          SUM(CASE WHEN verdict IN ('REMOVED', 'FLAGGED') THEN 1 ELSE 0 END) AS flagged,
          COUNT(*) AS messages,
          CAST(SUM(CASE WHEN verdict IN ('REMOVED', 'FLAGGED') THEN 1 ELSE 0 END) AS REAL) / COUNT(*) AS ratio
        FROM raw_messages
        WHERE verdict IS NOT NULL
        GROUP BY uid
        ORDER BY ratio DESC, messages DESC
        LIMIT 30`,
      )
      .all() as Array<{ uid: number; ratio: number; messages: number; flagged: number }>
  }

  countRecentRaw(roomId: number, sinceMs: number): number {
    if (roomId <= 0) return 0
    const row = this.db
      .prepare('SELECT COUNT(*) AS n FROM raw_messages WHERE room_id = ? AND received_at >= ?')
      .get(roomId, sinceMs) as { n: number }
    return row.n
  }

  listBans(filter: { liveKey?: string; roomId?: number }, limit = 100): BanRecord[] {
    const where = ["b.status IN ('ok', 'suppressed', 'ignored')"]
    const args: Array<string | number> = []
    if (filter.liveKey) {
      where.push('b.live_key = ?')
      args.push(filter.liveKey)
    }
    if (filter.roomId !== undefined) {
      where.push('v.room_id = ?')
      args.push(filter.roomId)
    }
    return this.db
      .prepare(
        `SELECT b.created_at AS createdAt, b.uid AS uid, b.live_key AS liveKey,
          COALESCE(v.room_id, 0) AS roomId,
          COALESCE(v.reason, '') AS reason,
          COALESCE(NULLIF(r.uname, ''), (SELECT rm.uname FROM raw_messages rm WHERE rm.uid = b.uid AND rm.uname != '' ORDER BY rm.id DESC LIMIT 1), '') AS uname,
          COALESCE(NULLIF(r.text, ''), (SELECT rm.text FROM raw_messages rm WHERE rm.uid = b.uid AND rm.text != '' ORDER BY rm.id DESC LIMIT 1), '') AS text
        FROM ban_attempts b
        LEFT JOIN user_verdicts v ON v.id = b.verdict_id
        LEFT JOIN raw_messages r ON r.msg_id = json_extract(v.msg_ids, '$[0]')
        WHERE ${where.join(' AND ')}
        ORDER BY b.id DESC
        LIMIT ?`,
      )
      .all(...args, limit) as unknown as BanRecord[]
  }

  listAlertDanmu(roomId: number, limit = 40): AlertDanmu[] {
    if (roomId <= 0) return []
    const rows = this.db
      .prepare(
        `SELECT ts, uid, uname, text, verdict, confidence, reason
        FROM (
          SELECT id, ts, uid, uname, text, verdict, confidence, COALESCE(reason, '') AS reason
          FROM raw_messages
          WHERE room_id = ? AND verdict IN ('REMOVED', 'FLAGGED')
          ORDER BY id DESC
          LIMIT ?
        )
        ORDER BY id ASC`,
      )
      .all(roomId, limit) as unknown as AlertDanmu[]
    return rows
  }

  countSessionBans(liveKey: string): number {
    if (!liveKey) return 0
    const row = this.db
      .prepare(
        `SELECT COUNT(DISTINCT uid) AS n FROM ban_attempts
        WHERE live_key = ? AND status IN ('ok', 'suppressed', 'ignored')`,
      )
      .get(liveKey) as { n: number }
    return row.n
  }

  recentVerdicts(limit = 50): StoredVerdict[] {
    return this.db
      .prepare(
        `SELECT id, live_key AS liveKey, uid, verdict, confidence, category, source, reason, msg_ids AS msgIds, created_at AS createdAt
        FROM user_verdicts ORDER BY id DESC LIMIT ?`,
      )
      .all(limit) as unknown as StoredVerdict[]
  }

  exportVerdicts(limit = 10_000): StoredVerdict[] {
    return this.recentVerdicts(limit).reverse()
  }
}
