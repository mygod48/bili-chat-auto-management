import { chmodSync, mkdirSync } from 'node:fs'
import path from 'node:path'
import { isPositiveId, parseBiliJson } from 'bili-live-guard-typings'
import { DatabaseSync } from 'node:sqlite'
import type { GovSnapshot } from './governance.ts'
import type { GuardConfig } from '../dsh/config.ts'

const WEEK_MS = 7 * 24 * 60 * 60 * 1000

export interface StoredVerdict {
  id: number
  liveKey: string
  uid: string
  verdict: string
  confidence: string
  category: string
  source: string
  reason: string
  msgIds: string
  createdAt: number
}

export interface PriorDanmu {
  uid: string
  uname: string
  text: string
  ts: number
}

export interface AlertDanmu {
  ts: number
  uid: string
  uname: string
  text: string
  verdict: string
  confidence: string
  reason: string
  msgId: string
  prior: PriorDanmu[]
  aiOpinion: string
}

export interface HandledDanmu extends AlertDanmu {
  handling: string
  handlingResult: string
}

export interface OpenAlert {
  msgId: string
  uid: string
  uname: string
  text: string
  reason: string
}

export interface BanRecord {
  createdAt: number
  uid: string
  uname: string
  text: string
  reason: string
  liveKey: string
  roomId: string
  msgId: string
  prior: PriorDanmu[]
}

export interface StoredAlert {
  id: number
  level: string
  code: string
  message: string
  createdAt: number
}

function columnType(db: DatabaseSync, table: string, name: string): string {
  const rows = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string; type: string }>
  return rows.find((row) => row.name === name)?.type.toUpperCase() ?? ''
}

function migrateIdText(db: DatabaseSync): void {
  if (columnType(db, 'raw_messages', 'uid') !== 'INTEGER') return
  db.exec('BEGIN')
  db.exec(`
    CREATE TABLE raw_messages_text (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      msg_id TEXT NOT NULL UNIQUE,
      room_id TEXT NOT NULL,
      live_key TEXT NOT NULL,
      uid TEXT NOT NULL,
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
    INSERT INTO raw_messages_text
      SELECT id, msg_id, CAST(room_id AS TEXT), live_key, CAST(uid AS TEXT), uname, text, ts, received_at,
        local_flags, verdict, confidence, category, source, reason, batch_id
      FROM raw_messages;
    DROP TABLE raw_messages;
    ALTER TABLE raw_messages_text RENAME TO raw_messages;
    CREATE INDEX IF NOT EXISTS raw_messages_uid ON raw_messages(uid);
    CREATE INDEX IF NOT EXISTS raw_messages_received ON raw_messages(received_at);
    CREATE TABLE user_verdicts_text (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      live_key TEXT NOT NULL,
      room_id TEXT NOT NULL,
      uid TEXT NOT NULL,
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
    INSERT INTO user_verdicts_text
      SELECT id, live_key, CAST(room_id AS TEXT), CAST(uid AS TEXT), window_start, window_end, verdict,
        confidence, category, reason, source, msg_ids, created_at
      FROM user_verdicts;
    DROP TABLE user_verdicts;
    ALTER TABLE user_verdicts_text RENAME TO user_verdicts;
    CREATE INDEX IF NOT EXISTS user_verdicts_uid ON user_verdicts(uid);
    CREATE INDEX IF NOT EXISTS user_verdicts_live ON user_verdicts(live_key);
    CREATE TABLE ban_attempts_text (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      live_key TEXT NOT NULL,
      uid TEXT NOT NULL,
      verdict_id INTEGER,
      status TEXT NOT NULL,
      detail TEXT NOT NULL DEFAULT '',
      created_at INTEGER NOT NULL
    );
    INSERT INTO ban_attempts_text
      SELECT id, live_key, CAST(uid AS TEXT), verdict_id, status, detail, created_at
      FROM ban_attempts;
    DROP TABLE ban_attempts;
    ALTER TABLE ban_attempts_text RENAME TO ban_attempts;
  `)
  db.exec('COMMIT')
}

function ensureColumn(db: DatabaseSync, table: string, name: string, definition: string): void {
  if (columnType(db, table, name) !== '') return
  db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${definition}`)
}

function lockDown(file: string): void {
  try {
    chmodSync(file, 0o600)
  } catch {
    /* windows may ignore the mode */
  }
}

export function autoSettledAtStore(input: {
  verdict: string | null
  category: string | null
  source: string | null
  autoBan: boolean
  settleSpam: boolean
}): boolean {
  if (input.verdict !== 'BANNED' || !input.autoBan) return false
  if (input.category === 'spam' && input.source === 'local_rule') return input.settleSpam
  return true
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
        room_id TEXT NOT NULL,
        live_key TEXT NOT NULL,
        uid TEXT NOT NULL,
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
        room_id TEXT NOT NULL,
        uid TEXT NOT NULL,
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
        uid TEXT NOT NULL,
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
    migrateIdText(this.db)
    ensureColumn(this.db, 'ban_attempts', 'text', "TEXT NOT NULL DEFAULT ''")
    ensureColumn(this.db, 'ban_attempts', 'reason', "TEXT NOT NULL DEFAULT ''")
    ensureColumn(this.db, 'ban_attempts', 'uname', "TEXT NOT NULL DEFAULT ''")
    ensureColumn(this.db, 'ban_attempts', 'msg_id', "TEXT NOT NULL DEFAULT ''")
    ensureColumn(this.db, 'raw_messages', 'handled_mode', 'TEXT')
    ensureColumn(this.db, 'raw_messages', 'handled_result', 'TEXT')
    ensureColumn(this.db, 'raw_messages', 'prior_json', "TEXT NOT NULL DEFAULT ''")
    ensureColumn(this.db, 'raw_messages', 'ai_opinion', "TEXT NOT NULL DEFAULT ''")
    ensureColumn(this.db, 'raw_messages', 'auto_settled', 'INTEGER NOT NULL DEFAULT 0')
    this.db.exec(`UPDATE raw_messages SET verdict = 'BANNED' WHERE verdict = 'REMOVED'`)
    this.db.exec(`UPDATE user_verdicts SET verdict = 'BANNED' WHERE verdict = 'REMOVED'`)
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
      return parseBiliJson(raw) as GuardConfig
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
    roomId: string
    liveKey: string
    uid: string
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
    aiOpinion?: string
    autoSettled?: boolean
  }): void {
    this.db
      .prepare(
        `INSERT OR IGNORE INTO raw_messages
        (msg_id, room_id, live_key, uid, uname, text, ts, received_at, local_flags, verdict, confidence, category, source, reason, batch_id, ai_opinion, auto_settled)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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
        (input.aiOpinion ?? '').slice(0, 200),
        input.autoSettled ? 1 : 0,
      )
    if (input.verdict === 'BANNED' || input.verdict === 'FLAGGED') this.rememberPrior(input.roomId, input.uid, input.msgId)
  }

  insertVerdict(input: {
    liveKey: string
    roomId: string
    uid: string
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
    uid: string
    verdictId: number | null
    status: string
    detail: string
    createdAt: number
    text?: string
    reason?: string
    uname?: string
    msgId?: string
  }): void {
    this.db
      .prepare(
        `INSERT INTO ban_attempts
        (live_key, uid, verdict_id, status, detail, created_at, text, reason, uname, msg_id)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        input.liveKey,
        input.uid,
        input.verdictId,
        input.status,
        input.detail,
        input.createdAt,
        input.text ?? '',
        input.reason ?? '',
        input.uname ?? '',
        input.msgId ?? '',
      )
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

  removedHighUsers(): Array<{ uid: string; removedHigh: number; verdicts: number }> {
    return this.db
      .prepare(
        `SELECT uid,
          SUM(CASE WHEN verdict = 'BANNED' AND confidence = 'HIGH' THEN 1 ELSE 0 END) AS removedHigh,
          COUNT(*) AS verdicts
        FROM user_verdicts
        GROUP BY uid
        ORDER BY (removedHigh > 0) DESC, removedHigh DESC, uid ASC
        LIMIT 30`,
      )
      .all() as Array<{ uid: string; removedHigh: number; verdicts: number }>
  }

  ratioUsers(): Array<{ uid: string; ratio: number; messages: number; flagged: number }> {
    return this.db
      .prepare(
        `SELECT uid,
          SUM(CASE WHEN verdict IN ('BANNED', 'FLAGGED') THEN 1 ELSE 0 END) AS flagged,
          COUNT(*) AS messages,
          CAST(SUM(CASE WHEN verdict IN ('BANNED', 'FLAGGED') THEN 1 ELSE 0 END) AS REAL) / COUNT(*) AS ratio
        FROM raw_messages
        WHERE verdict IS NOT NULL
        GROUP BY uid
        ORDER BY ratio DESC, messages DESC
        LIMIT 30`,
      )
      .all() as Array<{ uid: string; ratio: number; messages: number; flagged: number }>
  }

  countRecentRaw(roomId: string, sinceMs: number): number {
    if (!isPositiveId(roomId)) return 0
    const row = this.db
      .prepare('SELECT COUNT(*) AS n FROM raw_messages WHERE room_id = ? AND received_at >= ?')
      .get(roomId, sinceMs) as { n: number }
    return row.n
  }

  listBans(filter: { liveKey?: string; roomId?: string }, limit = 100): BanRecord[] {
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
    const rows = this.db
      .prepare(
        `SELECT b.created_at AS createdAt, b.uid AS uid, b.live_key AS liveKey,
          COALESCE(v.room_id, '') AS roomId,
          COALESCE(NULLIF(b.reason, ''), NULLIF(v.reason, ''), '') AS reason,
          COALESCE(NULLIF(b.uname, ''), NULLIF(r.uname, ''), '') AS uname,
          COALESCE(NULLIF(b.text, ''), NULLIF(r.text, ''), '') AS text,
          COALESCE(NULLIF(b.msg_id, ''), '') AS msgId,
          COALESCE(r.prior_json, '') AS priorJson
        FROM ban_attempts b
        LEFT JOIN user_verdicts v ON v.id = b.verdict_id
        LEFT JOIN raw_messages r ON r.msg_id = COALESCE(NULLIF(b.msg_id, ''), json_extract(v.msg_ids, '$[0]'))
        WHERE ${where.join(' AND ')}
        ORDER BY b.id DESC
        LIMIT ?`,
      )
      .all(...args, limit) as unknown as Array<BanRecord & { priorJson: string }>
    return rows.map((row) => ({
      createdAt: row.createdAt,
      uid: row.uid,
      uname: row.uname,
      text: row.text,
      reason: row.reason,
      liveKey: row.liveKey,
      roomId: row.roomId,
      msgId: row.msgId,
      prior: parsePrior(row.priorJson),
    }))
  }

  latestAlertId(roomId: string): number {
    if (!isPositiveId(roomId)) return 0
    const row = this.db
      .prepare(
        `SELECT MAX(id) AS id FROM raw_messages WHERE room_id = ? AND verdict IN ('BANNED', 'FLAGGED')`,
      )
      .get(roomId) as { id: number | null } | undefined
    return typeof row?.id === 'number' ? row.id : 0
  }

  private listOpenAlerts(roomId: string, limit: number): AlertDanmu[] {
    const rows = this.db
      .prepare(
        `SELECT ts, uid, uname, text, verdict, confidence, reason, msgId, aiOpinion, priorJson
        FROM (
          SELECT id, ts, uid, uname, text, verdict, confidence, COALESCE(reason, '') AS reason,
            msg_id AS msgId, COALESCE(ai_opinion, '') AS aiOpinion, COALESCE(prior_json, '') AS priorJson
          FROM raw_messages
          WHERE room_id = ?
            AND (handled_mode IS NULL OR handled_mode = '')
            AND COALESCE(auto_settled, 0) = 0
            AND verdict IN ('FLAGGED', 'BANNED')
          ORDER BY id DESC
          LIMIT ?
        )
        ORDER BY id ASC`,
      )
      .all(roomId, limit) as unknown as Array<AlertDanmu & { priorJson: string }>
    return rows.map(mapAlert)
  }

  private listClosedAlerts(roomId: string, limit: number): HandledDanmu[] {
    const rows = this.db
      .prepare(
        `SELECT ts, uid, uname, text, verdict, confidence, reason, msgId, handling, handlingResult, aiOpinion, priorJson
        FROM (
          SELECT id, ts, uid, uname, text, verdict, confidence, COALESCE(reason, '') AS reason,
            msg_id AS msgId, handled_mode AS handling, COALESCE(handled_result, '') AS handlingResult,
            COALESCE(ai_opinion, '') AS aiOpinion, COALESCE(prior_json, '') AS priorJson
          FROM raw_messages
          WHERE room_id = ? AND verdict IN ('BANNED', 'FLAGGED')
            AND (
              handled_mode IN ('auto', 'manual')
              OR COALESCE(auto_settled, 0) = 1
            )
          ORDER BY id DESC
          LIMIT ?
        )
        ORDER BY id ASC`,
      )
      .all(roomId, limit) as unknown as Array<HandledDanmu & { priorJson: string }>
    return rows.map((row) => ({ ...mapAlert(row), handling: row.handling, handlingResult: row.handlingResult }))
  }

  listAlertDanmu(roomId: string, limit = 40): AlertDanmu[] {
    if (!isPositiveId(roomId)) return []
    return this.listOpenAlerts(roomId, limit)
  }

  listHandledDanmu(roomId: string, limit = 40): HandledDanmu[] {
    if (!isPositiveId(roomId)) return []
    return this.listClosedAlerts(roomId, limit)
  }

  latestPrior(roomId: string, uid: string, text = ''): PriorDanmu[] {
    if (!isPositiveId(roomId) || !isPositiveId(uid)) return []
    const sample = text.trim().slice(0, 200)
    if (sample !== '') {
      const matched = this.db
        .prepare(
          `SELECT COALESCE(prior_json, '') AS priorJson FROM raw_messages
          WHERE room_id = ? AND uid = ? AND text = ? AND verdict IN ('BANNED', 'FLAGGED')
          ORDER BY id DESC LIMIT 1`,
        )
        .get(roomId, uid, sample) as { priorJson: string } | undefined
      if (matched) return parsePrior(matched.priorJson)
    }
    const row = this.db
      .prepare(
        `SELECT COALESCE(prior_json, '') AS priorJson FROM raw_messages
        WHERE room_id = ? AND uid = ? AND verdict IN ('BANNED', 'FLAGGED') AND prior_json != ''
        ORDER BY id DESC LIMIT 1`,
      )
      .get(roomId, uid) as { priorJson: string } | undefined
    return parsePrior(row?.priorJson)
  }

  private rememberPrior(roomId: string, uid: string, msgId: string): void {
    const current = this.db.prepare('SELECT id, ts FROM raw_messages WHERE msg_id = ?').get(msgId) as
      | { id: number; ts: number }
      | undefined
    if (!current) return
    const rows = this.db
      .prepare(
        `SELECT uid, uname, text, ts FROM raw_messages
        WHERE room_id = ? AND uid = ? AND id != ?
          AND (ts < ? OR (ts = ? AND id < ?))
        ORDER BY ts DESC, id DESC
        LIMIT 10`,
      )
      .all(roomId, uid, current.id, current.ts, current.ts, current.id) as unknown as PriorDanmu[]
    const prior = rows.reverse().map((row) => ({
      uid: String(row.uid ?? ''),
      uname: String(row.uname ?? ''),
      text: String(row.text ?? ''),
      ts: typeof row.ts === 'number' ? row.ts : 0,
    }))
    this.db.prepare('UPDATE raw_messages SET prior_json = ? WHERE msg_id = ?').run(JSON.stringify(prior), msgId)
  }

  latestOpenAlert(roomId: string, uid: string): OpenAlert | null {
    if (!isPositiveId(roomId) || !isPositiveId(uid)) return null
    const row = this.db
      .prepare(
        `SELECT msg_id AS msgId, uid, uname, text, COALESCE(reason, '') AS reason
        FROM raw_messages
        WHERE room_id = ? AND uid = ? AND verdict IN ('BANNED', 'FLAGGED')
          AND (handled_mode IS NULL OR handled_mode = '')
        ORDER BY id DESC
        LIMIT 1`,
      )
      .get(roomId, uid) as OpenAlert | undefined
    return row ?? null
  }

  markMessages(msgIds: string[], mode: 'auto' | 'manual', result: string): void {
    const update = this.db.prepare(
      `UPDATE raw_messages SET handled_mode = ?, handled_result = ?
      WHERE msg_id = ? AND verdict IN ('BANNED', 'FLAGGED')
        AND (handled_mode IS NULL OR handled_mode = '')`,
    )
    for (const msgId of msgIds) {
      if (msgId !== '') update.run(mode, result, msgId)
    }
  }

  markOpenAlerts(roomId: string, uid: string, mode: 'auto' | 'manual', result: string): void {
    if (!isPositiveId(roomId) || !isPositiveId(uid)) return
    this.db
      .prepare(
        `UPDATE raw_messages SET handled_mode = ?, handled_result = ?
        WHERE room_id = ? AND uid = ? AND verdict IN ('BANNED', 'FLAGGED')
          AND (handled_mode IS NULL OR handled_mode = '')`,
      )
      .run(mode, result, roomId, uid)
  }

  openAlert(roomId: string, msgId: string): OpenAlert | null {
    if (!isPositiveId(roomId) || msgId === '') return null
    const row = this.db
      .prepare(
        `SELECT msg_id AS msgId, uid, uname, text, COALESCE(reason, '') AS reason
        FROM raw_messages
        WHERE room_id = ? AND msg_id = ? AND verdict IN ('BANNED', 'FLAGGED')
          AND (handled_mode IS NULL OR handled_mode = '')`,
      )
      .get(roomId, msgId) as OpenAlert | undefined
    return row ?? null
  }

  setBanReason(msgId: string, reason: string): void {
    const row = this.db.prepare('SELECT id FROM ban_attempts WHERE msg_id = ? ORDER BY id DESC LIMIT 1').get(msgId) as { id: number } | undefined
    if (!row) return
    this.db.prepare('UPDATE ban_attempts SET reason = ? WHERE id = ?').run(reason.slice(0, 200), row.id)
  }

  holdFailedSpamReview(msgId: string): void {
    if (msgId === '') return
    this.db
      .prepare(
        `UPDATE raw_messages SET verdict = 'FLAGGED', confidence = 'MEDIUM', auto_settled = 0
        WHERE msg_id = ? AND source = 'spam_review' AND verdict = 'BANNED'
          AND (handled_mode IS NULL OR handled_mode = '')`,
      )
      .run(msgId)
  }

  ignoreAlert(roomId: string, msgId: string): boolean {
    if (!isPositiveId(roomId) || msgId === '') return false
    const result = this.db
      .prepare(
        `UPDATE raw_messages SET handled_mode = 'manual', handled_result = 'ignore'
        WHERE room_id = ? AND msg_id = ? AND verdict IN ('BANNED', 'FLAGGED')
          AND (handled_mode IS NULL OR handled_mode = '')`,
      )
      .run(roomId, msgId)
    return result.changes > 0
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

export function parsePrior(raw: unknown): PriorDanmu[] {
  if (typeof raw !== 'string' || raw === '') return []
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return []
  }
  if (!Array.isArray(parsed)) return []
  const rows: PriorDanmu[] = []
  for (const item of parsed) {
    if (typeof item !== 'object' || item === null) continue
    const record = item as Record<string, unknown>
    if (typeof record.text !== 'string') continue
    rows.push({
      uid: typeof record.uid === 'string' ? record.uid : '',
      uname: typeof record.uname === 'string' ? record.uname : '',
      text: record.text,
      ts: typeof record.ts === 'number' ? record.ts : 0,
    })
  }
  return rows.slice(0, 10)
}

function mapAlert(row: AlertDanmu & { priorJson: string }): AlertDanmu {
  return {
    ts: row.ts,
    uid: row.uid,
    uname: row.uname,
    text: row.text,
    verdict: row.verdict,
    confidence: row.confidence,
    reason: row.reason,
    msgId: row.msgId,
    prior: parsePrior(row.priorJson),
    aiOpinion: row.aiOpinion ?? '',
  }
}
