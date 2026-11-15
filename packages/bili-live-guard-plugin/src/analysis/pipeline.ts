import { sendBan } from './ban.ts'
import type { BarrageDb } from './db.ts'
import { classifyBatch, createFilterState, type ClassifiedDanmu, type FilterState, type IncomingDanmu } from '../collector/filter.ts'
import {
  decideAttempt,
  minuteOf,
  noteOutbound,
  rollToMinute,
  type GovSnapshot,
} from './governance.ts'
import { mergeByUser, type VerdictPiece } from './merge.ts'
import { clipBytes, nextParseStreak, parseModelOutput } from './model-output.ts'
import { reviewPrompt, userPrompt } from './prompt.ts'
import type { SerialGate } from './queue.ts'
import { cookieHeader, type SessionStore } from './session-store.ts'
import { runSelfCheck } from './self-check.ts'
import type { GuardConfig } from '../dsh/config.ts'

export interface BatchDeps {
  config: () => GuardConfig
  db: BarrageDb
  sessions: SessionStore
  filter: FilterState
  gov: () => GovSnapshot
  setGov: (snapshot: GovSnapshot) => void
  queue: SerialGate
  now: () => number
  fetchImpl: typeof fetch
  complete: (system: string, user: string, temperature: number) => Promise<string>
  parseStreak: () => number
  setParseStreak: (streak: number) => void
  liveKey: () => Promise<string>
  roomId: () => number
  anchorUid: () => number
  alert: (level: string, code: string, message: string) => void
}

function positive(value: unknown): number | null {
  if (typeof value === 'number' && Number.isSafeInteger(value) && value > 0) return value
  return null
}

export function readIncoming(body: unknown): { ok: true; messages: IncomingDanmu[] } | { ok: false; message: string } {
  if (typeof body !== 'object' || body === null) return { ok: false, message: 'invalid json' }
  const messages = (body as { messages?: unknown }).messages
  if (!Array.isArray(messages)) return { ok: false, message: 'invalid json' }
  if (messages.length > 40) return { ok: false, message: 'batch too large' }
  const incoming: IncomingDanmu[] = []
  for (const item of messages) {
    if (typeof item !== 'object' || item === null) return { ok: false, message: 'invalid json' }
    const record = item as Record<string, unknown>
    const uid = positive(record.uid)
    if (typeof record.msg_id !== 'string' || record.msg_id === '' || uid === null || typeof record.text !== 'string') {
      return { ok: false, message: 'invalid json' }
    }
    const ts = typeof record.ts === 'number' && Number.isFinite(record.ts) ? record.ts : Date.now() / 1000
    incoming.push({
      msg_id: record.msg_id.slice(0, 128),
      uid,
      uname: typeof record.uname === 'string' ? record.uname.slice(0, 64) : '',
      text: record.text.slice(0, 200),
      ts: ts > 10_000_000_000 ? ts / 1000 : ts,
      isAdmin: record.is_admin === true,
      isGuard: record.is_guard === true,
      emoticonOnly: record.emoticon_only === true,
    })
  }
  return { ok: true, messages: incoming }
}

function piecesFrom(rows: ClassifiedDanmu[], modelById: Map<string, VerdictPiece>): VerdictPiece[] {
  const pieces: VerdictPiece[] = []
  for (const row of rows) {
    if (row.duplicate || row.verdict === null) {
      const model = modelById.get(row.message.msg_id)
      if (model) pieces.push(model)
      continue
    }
    pieces.push({
      msgId: row.message.msg_id,
      uid: row.message.uid,
      ts: row.message.ts,
      text: row.message.text,
      verdict: row.verdict,
      confidence: row.confidence ?? 'LOW',
      category: row.category,
      source: row.source ?? 'local_rule',
      reason: row.reason,
    })
  }
  return pieces
}

export async function handleBatch(deps: BatchDeps, messages: IncomingDanmu[]): Promise<{ status: number; body: { ok: boolean; message: string } }> {
  const admitted = await deps.queue.enter()
  if (!admitted) return { status: 429, body: { ok: false, message: 'busy' } }
  try {
    const config = deps.config()
    const session = deps.sessions.load()
    const loginUid = session.execution?.loginUid ?? 0
    const rows = classifyBatch(deps.filter, messages, {
      nowMs: deps.now(),
      anchorUid: deps.anchorUid(),
      loginUid,
      whitelist: config.whitelist_uids,
      windowSeconds: config.spam_window_seconds,
      threshold: config.spam_msg_count_threshold,
    })
    const modelRows = rows.filter((row) => row.sendToModel)
    const liveKey = await deps.liveKey()
    const roomId = deps.roomId()
    const nowMs = deps.now()
    let parseFailed = false
    let excerpt = ''
    const modelById = new Map<string, VerdictPiece>()
    if (modelRows.length > 0) {
      const expected = modelRows.map((row) => row.message.msg_id)
      const prompt = userPrompt(modelRows.map((row) => row.message))
      let raw = ''
      let transportFailed = false
      try {
        raw = await deps.complete(reviewPrompt(config.ban_policy), prompt, config.temperature)
      } catch {
        transportFailed = true
      }
      if (transportFailed) {
        parseFailed = true
        excerpt = clipBytes(prompt)
        deps.alert('warn', 'model', '模型没有返回，本批不禁言')
      } else {
      const parsed = parseModelOutput(raw, expected)
      const streak = nextParseStreak(deps.parseStreak(), parsed.ok)
      deps.setParseStreak(streak.streak)
      if (streak.alert) deps.alert('warn', 'parse_error', '连续 3 批模型输出无法解析，本批不禁言')
      if (!parsed.ok) {
        parseFailed = true
        excerpt = clipBytes(raw || prompt)
      } else {
        for (const item of parsed.items) {
          const sourceRow = modelRows.find((row) => row.message.msg_id === item.msg_id)
          if (!sourceRow) continue
          modelById.set(item.msg_id, {
            msgId: item.msg_id,
            uid: sourceRow.message.uid,
            ts: sourceRow.message.ts,
            text: sourceRow.message.text,
            verdict: item.verdict,
            confidence: item.confidence,
            category: item.category,
            source: 'model',
            reason: item.reason,
          })
        }
      }
      }
    }
    const batchId = deps.db.insertBatch(liveKey, parseFailed ? 'PARSE_ERROR' : 'ok', excerpt, nowMs)
    const pieces = parseFailed
      ? piecesFrom(
          rows.filter((row) => !row.sendToModel),
          new Map(),
        )
      : piecesFrom(rows, modelById)
    const byMsg = new Map(pieces.map((piece) => [piece.msgId, piece]))
    for (const row of rows) {
      if (row.duplicate) continue
      const piece = byMsg.get(row.message.msg_id)
      deps.db.insertRaw({
        msgId: row.message.msg_id,
        roomId,
        liveKey,
        uid: row.message.uid,
        uname: row.message.uname,
        text: row.message.text,
        ts: row.message.ts,
        receivedAt: nowMs,
        flags: { spam: row.spam, duplicate: false },
        verdict: piece?.verdict ?? (parseFailed && row.sendToModel ? null : row.verdict),
        confidence: piece?.confidence ?? null,
        category: piece?.category ?? (parseFailed && row.sendToModel ? 'PARSE_ERROR' : row.category),
        source: piece?.source ?? row.source,
        reason: piece?.reason ?? row.reason,
        batchId,
      })
    }
    if (!parseFailed) {
      const merged = mergeByUser(pieces)
      for (const item of merged) {
        const verdictId = deps.db.insertVerdict({
          liveKey,
          roomId,
          uid: item.uid,
          windowStart: item.windowStart,
          windowEnd: item.windowEnd,
          verdict: item.verdict,
          confidence: item.confidence,
          category: item.category,
          source: item.source,
          reason: item.reason,
          msgIds: item.msgIds,
          createdAt: nowMs,
        })
        await govern(deps, {
          verdictId,
          liveKey,
          roomId,
          uid: item.uid,
          text: item.texts[0] ?? '',
          verdict: item.verdict,
          confidence: item.confidence,
          source: item.source,
          category: item.category,
          nowMs,
        })
      }
    }
    deps.db.purgeRaw(nowMs)
    return { status: 200, body: { ok: true, message: parseFailed ? 'parse error' : 'stored' } }
  } finally {
    deps.queue.leave()
  }
}

async function govern(
  deps: BatchDeps,
  input: {
    verdictId: number
    liveKey: string
    roomId: number
    uid: number
    text: string
    verdict: 'REMOVED' | 'FLAGGED' | 'APPROVED'
    confidence: 'HIGH' | 'MEDIUM' | 'LOW'
    source: string
    category: string
    nowMs: number
  },
): Promise<void> {
  const config = deps.config()
  const session = deps.sessions.load()
  const loginUid = session.execution?.loginUid ?? 0
  const whitelisted =
    config.whitelist_uids.includes(input.uid) ||
    (deps.anchorUid() > 0 && input.uid === deps.anchorUid()) ||
    (loginUid > 0 && input.uid === loginUid)
  let snapshot = rollToMinute(deps.gov(), minuteOf(input.nowMs))
  const needsCheck =
    config.auto_ban_enabled &&
    snapshot.phase === 'armed' &&
    config.ban_hour === 0 &&
    input.verdict === 'REMOVED' &&
    input.confidence === 'HIGH' &&
    !whitelisted &&
    (input.source === 'model' || (input.source === 'local_rule' && input.category === 'spam'))
  if (needsCheck && input.nowMs - snapshot.selfCheckAt >= 60_000 && session.execution) {
    const ok = await runSelfCheck({
      fetchImpl: deps.fetchImpl,
      cookieHeader: cookieHeader(session.execution),
      loginUid: session.execution.loginUid,
      anchorUid: deps.anchorUid(),
      roomId: input.roomId,
    })
    snapshot = { ...snapshot, selfCheckAt: input.nowMs, selfCheckOk: ok }
    if (!ok) deps.alert('warn', 'self_check', '自检未通过，本分钟不再发出禁言')
  }
  const decision = decideAttempt(snapshot, {
    autoBan: config.auto_ban_enabled,
    banHour: config.ban_hour,
    limit: config.ban_rate_limit_per_min,
    minuteIndex: minuteOf(input.nowMs),
    verdict: input.verdict,
    confidence: input.confidence,
    source: input.source,
    category: input.category,
    whitelisted,
    selfCheckOk: snapshot.selfCheckOk,
  })
  deps.setGov(snapshot)
  if (decision.status === 'skip') return
  if (!decision.send) {
    deps.db.insertBan({
      liveKey: input.liveKey,
      uid: input.uid,
      verdictId: input.verdictId,
      status: decision.status,
      detail: '',
      createdAt: input.nowMs,
    })
    return
  }
  if (!session.execution) {
    deps.db.insertBan({
      liveKey: input.liveKey,
      uid: input.uid,
      verdictId: input.verdictId,
      status: 'self_check',
      detail: '',
      createdAt: input.nowMs,
    })
    return
  }
  const result = await sendBan({
    fetchImpl: deps.fetchImpl,
    roomId: input.roomId,
    uid: input.uid,
    text: input.text,
    csrf: session.execution.cookies.bili_jct,
    cookieHeader: cookieHeader(session.execution),
  })
  const kind = result.kind === 'failed' ? 'unknown' : result.kind
  const next = noteOutbound(deps.gov(), kind, minuteOf(input.nowMs))
  deps.setGov(next)
  deps.db.insertBan({
    liveKey: input.liveKey,
    uid: input.uid,
    verdictId: input.verdictId,
    status: result.kind,
    detail: result.code === null ? '' : String(result.code),
    createdAt: input.nowMs,
  })
  if (result.kind === 'login' || result.kind === 'csrf') deps.alert('warn', 'degraded', '登录态失效，已停止执行')
  if (result.kind === 'permission') deps.alert('warn', 'circuit', '权限不足，已熔断')
  if (next.phase === 'circuitOpen' && snapshot.phase !== 'circuitOpen' && result.kind !== 'permission') {
    deps.alert('warn', 'circuit', '连续两个执行分钟只有失败，已熔断')
  }
}

export function freshFilter(): FilterState {
  return createFilterState()
}
