import { sendBan, sendPrivateMessage, spamPrivateNotice } from './ban.ts'
import { attachHint } from './error-hint.ts'
import { autoSettledAtStore, type BarrageDb } from './db.ts'
import { classifyBatch, createFilterState, fixedDanmuLines, FLUSH_MAX, spamCheckEnabled, type ClassifiedDanmu, type FilterState, type IncomingDanmu } from '../collector/filter.ts'
import {
  decideAttempt,
  minuteOf,
  noteOutbound,
  rollToMinute,
  type GovSnapshot,
} from './governance.ts'
import { mergeByUser, type VerdictPiece } from './merge.ts'
import { clipBytes, nextParseStreak, parseLiveModelOutput } from './model-output.ts'
import { liveReviewPrompt, parseSpamReview, SPAM_REVIEW_PROMPT, userPrompt } from './prompt.ts'
import type { SerialGate } from './queue.ts'
import { cookieHeader, type SessionStore } from './session-store.ts'
import { runSelfCheck } from './self-check.ts'
import { biliId, isPositiveId, type BiliId } from 'bili-live-guard-typings'
import { logInfo } from '../dsh/redact.ts'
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
  roomId: () => BiliId
  anchorUid: () => BiliId
  liveState: () => 'unknown' | 'on' | 'off'
  alert: (level: string, code: string, message: string) => void
}

function positive(value: unknown): BiliId | null {
  const id = biliId(value)
  return isPositiveId(id) ? id : null
}

export function readIncoming(body: unknown): { ok: true; messages: IncomingDanmu[] } | { ok: false; message: string } {
  if (typeof body !== 'object' || body === null) return { ok: false, message: 'invalid json' }
  const messages = (body as { messages?: unknown }).messages
  if (!Array.isArray(messages)) return { ok: false, message: 'invalid json' }
  if (messages.length > FLUSH_MAX) return { ok: false, message: 'batch too large' }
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
      uname: row.message.uname,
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
    const loginUid = session.execution?.loginUid ?? ''
    const rows = classifyBatch(deps.filter, messages, {
      nowMs: deps.now(),
      anchorUid: deps.anchorUid(),
      loginUid,
      whitelist: config.whitelist_uids,
      windowSeconds: config.spam_window_seconds,
      threshold: config.spam_msg_count_threshold,
      detectSpam: spamCheckEnabled(config.spam_only_when_live, deps.liveState()),
      fixedTexts: fixedDanmuLines(config.fixed_danmu),
    })
    await reviewSpam(deps, rows, deps.roomId())
    const modelRows = rows.filter((row) => row.sendToModel)
    const liveKey = await deps.liveKey()
    const roomId = deps.roomId()
    const nowMs = deps.now()
    let parseFailed = false
    let excerpt = ''
    const modelById = new Map<string, VerdictPiece>()
    if (modelRows.length > 0) {
      const expected = modelRows.map((row) => row.message.msg_id)
      const prompt = userPrompt(modelRows.map((row, index) => ({ msg_id: String(index + 1), text: row.message.text })))
      let raw = ''
      let transportFailed = false
      try {
        raw = await deps.complete(liveReviewPrompt(config.ban_policy), prompt, config.temperature)
      } catch {
        transportFailed = true
      }
      if (transportFailed) {
        parseFailed = true
        excerpt = clipBytes(prompt)
        deps.alert('warn', 'model', '模型没有返回，本批不禁言')
      } else {
      const parsed = parseLiveModelOutput(raw, expected)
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
            uname: sourceRow.message.uname,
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
      const verdict = piece?.verdict ?? (parseFailed && row.sendToModel ? null : row.verdict)
      const category = piece?.category ?? (parseFailed && row.sendToModel ? 'PARSE_ERROR' : row.category)
      const source = piece?.source ?? row.source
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
        verdict,
        confidence: piece?.confidence ?? null,
        category,
        source,
        reason: piece?.reason ?? row.reason,
        batchId,
        aiOpinion: row.aiOpinion,
        autoSettled: autoSettledAtStore({
          verdict,
          category,
          source,
          autoBan: config.auto_ban_enabled,
          settleSpam: config.auto_ban_enabled && config.spam_only_when_live,
        }),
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
          text: item.triggerText,
          reason: item.reason,
          uname: item.triggerUname,
          msgId: item.triggerMsgId,
          alertMsgIds: item.alertMsgIds,
          verdict: item.verdict,
          confidence: item.confidence,
          source: item.source,
          category: item.category,
          nowMs,
        })
      }
      for (const row of rows) {
        if (row.source !== 'spam_review' || row.verdict !== 'BANNED') continue
        if (deps.db.openAlert(roomId, row.message.msg_id)) deps.db.holdFailedSpamReview(row.message.msg_id)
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
    roomId: BiliId
    uid: BiliId
    text: string
    reason: string
    uname: string
    msgId: string
    alertMsgIds: string[]
    verdict: 'BANNED' | 'FLAGGED' | 'APPROVED'
    confidence: 'HIGH' | 'MEDIUM' | 'LOW'
    source: string
    category: string
    nowMs: number
  },
): Promise<void> {
  const config = deps.config()
  const session = deps.sessions.load()
  const loginUid = session.execution?.loginUid ?? ''
  const whitelisted =
    config.whitelist_uids.includes(input.uid) ||
    (isPositiveId(deps.anchorUid()) && input.uid === deps.anchorUid()) ||
    (isPositiveId(loginUid) && input.uid === loginUid)
  let snapshot = rollToMinute(deps.gov(), minuteOf(input.nowMs))
  const confirmedSpam = input.source === 'spam_review'
  const needsCheck =
    config.auto_ban_enabled &&
    (snapshot.phase === 'armed' || confirmedSpam) &&
    config.ban_hour === 0 &&
    input.verdict === 'BANNED' &&
    input.confidence === 'HIGH' &&
    !whitelisted &&
    (input.source === 'model' || input.source === 'spam_review' || (input.source === 'local_rule' && input.category === 'spam'))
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
    confirmedSpam,
  })
  deps.setGov(snapshot)
  const noteBan = (status: string, detail: string) => {
    deps.db.insertBan({
      liveKey: input.liveKey,
      uid: input.uid,
      verdictId: input.verdictId,
      status,
      detail,
      createdAt: input.nowMs,
      text: input.text,
      reason: input.reason,
      uname: input.uname,
      msgId: input.msgId,
    })
  }
  if (decision.status === 'skip') return
  if (!decision.send) {
    noteBan(decision.status, '')
    return
  }
  if (!session.execution) {
    noteBan('self_check', '')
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
  noteBan(result.kind, result.code === null ? '' : String(result.code))
  if (result.kind === 'ok' || result.kind === 'ignored') {
    deps.db.markMessages(input.alertMsgIds, 'auto', 'session')
    if (confirmedSpam && session.execution) {
      const notice = await sendPrivateMessage({
        fetchImpl: deps.fetchImpl,
        senderUid: session.execution.loginUid,
        receiverUid: input.uid,
        text: spamPrivateNotice(input.roomId),
        csrf: session.execution.cookies.bili_jct,
        cookieHeader: cookieHeader(session.execution),
        nowMs: input.nowMs,
      })
      if (!notice.ok) logInfo(attachHint('room', `warn pm uid=${input.uid} ${notice.message}`))
    }
  }
  if (result.kind !== 'ok') {
    logInfo(
      attachHint(
        'room',
        `warn ban uid=${input.uid} kind=${result.kind} code=${result.code ?? '-'} message=${result.message}`,
      ),
    )
  }
  if (result.kind === 'login' || result.kind === 'csrf') deps.alert('warn', 'degraded', '登录态失效，已停止执行')
  if (result.kind === 'permission') deps.alert('warn', 'circuit', '权限不足，已熔断')
  if (next.phase === 'circuitOpen' && snapshot.phase !== 'circuitOpen' && result.kind !== 'permission') {
    deps.alert('warn', 'circuit', '连续两个执行分钟只有失败，已熔断')
  }
}

async function reviewSpam(deps: BatchDeps, rows: ClassifiedDanmu[], roomId: string): Promise<void> {
  const config = deps.config()
  const seen = new Set<string>()
  for (const row of rows) {
    if (!row.reviewTexts || row.reviewTexts.length === 0 || seen.has(row.message.uid)) continue
    seen.add(row.message.uid)
    if (deps.db.latestOpenAlert(roomId, row.message.uid)) continue
    const covered = new Set(row.reviewTexts.map((item) => item.msg_id))
    for (const other of rows) {
      if (other === row || !covered.has(other.message.msg_id) || !other.sendToModel) continue
      other.sendToModel = false
      other.verdict = null
      other.source = null
      other.category = ''
      other.reason = ''
    }
    let raw = ''
    try {
      raw = await deps.complete(SPAM_REVIEW_PROMPT, userPrompt(row.reviewTexts), config.temperature)
    } catch {
      raw = ''
    }
    const review = parseSpamReview(raw)
    row.aiOpinion = review.opinion
    row.category = 'spam'
    row.source = 'spam_review'
    if (review.pass) {
      row.verdict = 'BANNED'
      row.confidence = 'HIGH'
      row.reason = review.opinion
    } else {
      row.verdict = 'FLAGGED'
      row.confidence = review.confidence === 'HIGH' ? 'MEDIUM' : review.confidence
      row.reason = '刷屏'
    }
  }
}

export function freshFilter(): FilterState {
  return createFilterState()
}
