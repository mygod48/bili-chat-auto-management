export interface IncomingDanmu {
  msg_id: string
  uid: string
  uname: string
  text: string
  ts: number
  isAdmin: boolean
  isGuard: boolean
  emoticonOnly: boolean
  medalLevel?: number
}

export type Verdict = 'BANNED' | 'FLAGGED' | 'APPROVED'
export type Confidence = 'HIGH' | 'MEDIUM' | 'LOW'

export interface ReviewText {
  msg_id: string
  text: string
}

export interface ClassifiedDanmu {
  message: IncomingDanmu
  duplicate: boolean
  sendToModel: boolean
  verdict: Verdict | null
  confidence: Confidence | null
  category: string
  source: 'whitelist' | 'noise' | 'fixed' | 'local_rule' | 'model' | 'spam_review' | null
  reason: string
  spam: boolean
  aiOpinion: string
  reviewTexts: ReviewText[] | null
}

export interface SpamNote {
  msgId: string
  text: string
  ts: number
}

export interface FilterState {
  seenUntil: Map<string, number>
  hits: Map<string, SpamNote[]>
}

export interface FilterContext {
  nowMs: number
  anchorUid: string
  loginUid: string
  whitelist: string[]
  windowSeconds: number
  threshold: number
  detectSpam?: boolean
  fixedTexts?: readonly string[]
}

export function spamCheckEnabled(onlyWhenLive: boolean, liveState: 'unknown' | 'on' | 'off'): boolean {
  return !(onlyWhenLive && liveState === 'off')
}

const DEDUP_MS = 120_000
const AD_PATTERNS = [
  /加\s*微/,
  /微\s*信/,
  /威\s*信/,
  /v\s*x/i,
  /qq\s*群/i,
  /代练/,
  /代刷/,
  /返利/,
  /刷钻/,
  /https?:\/\//i,
  /私聊我/,
  /看主页/,
]

export function createFilterState(): FilterState {
  return { seenUntil: new Map(), hits: new Map() }
}

const PARTICLE = new Set([...'哈呵嘿嘻啊哦噢嗯哇呀哟唉呃额呐诶喔嗷呜哼'])

export function danmuLetters(text: string): string {
  return text
    .trim()
    .replace(/\[[^\[\]\n]{1,12}\]/g, '')
    .replace(/\p{Extended_Pictographic}/gu, '')
    .replace(/[\s\p{P}\p{S}]+/gu, '')
}

export function isNoise(text: string, emoticonOnly: boolean): boolean {
  const trimmed = text.trim()
  if (trimmed === '' || emoticonOnly) return true
  const body = trimmed.replace(/\[[^\[\]\n]{1,12}\]/g, '').replace(/\p{Extended_Pictographic}/gu, '')
  return !/\p{L}/u.test(body)
}

export function isInterjection(text: string): boolean {
  const letters = danmuLetters(text)
  if (letters === '') return false
  const chars = [...letters]
  if (chars.every((char) => PARTICLE.has(char))) return true
  return /^(?:ha)+$/i.test(letters) || /^h{2,}$/i.test(letters) || /^w{2,}$/i.test(letters) || /^e+m+$/i.test(letters)
}

const VOTE_BALLOTS = new Set(['同意', '不同意'])

export function isVoteBallot(text: string): boolean {
  return VOTE_BALLOTS.has(danmuLetters(text))
}

export function isAd(text: string): boolean {
  return AD_PATTERNS.some((pattern) => pattern.test(text))
}

export function normalizeFixedLine(value: string): string {
  return value.replace(/\p{Cf}/gu, '').replace(/\u00a0/g, ' ').trim()
}

export function fixedDanmuLines(text: string): string[] {
  const seen = new Set<string>()
  const lines: string[] = []
  for (const raw of text.split(/\r?\n/)) {
    const line = normalizeFixedLine(raw)
    if (line.length < 5 || seen.has(line)) continue
    seen.add(line)
    lines.push(line)
  }
  return lines
}

export function isFixedDanmu(text: string, lines: readonly string[]): boolean {
  if (lines.length === 0) return false
  const normalized = normalizeFixedLine(text)
  return lines.includes(normalized)
}

const HISTORY_LIMIT = 80

export function noteSpam(
  state: FilterState,
  message: { msg_id: string; uid: string; text: string; ts: number },
  windowSeconds: number,
  threshold: number,
): { spam: boolean; count: number; crossed: boolean } {
  const history = (state.hits.get(message.uid) ?? []).filter(
    (note) => message.ts - note.ts < 3600 && message.ts - note.ts >= 0,
  )
  history.push({ msgId: message.msg_id, text: message.text, ts: message.ts })
  state.hits.set(message.uid, history.length > HISTORY_LIMIT ? history.slice(history.length - HISTORY_LIMIT) : history)
  const windowNotes = history.filter((note) => message.ts - note.ts < windowSeconds)
  const count = windowNotes.length
  return { spam: count >= threshold, count, crossed: count === threshold }
}

export function spamReviewPack(
  state: FilterState,
  uid: string,
  newestTs: number,
  windowSeconds: number,
  threshold: number,
): ReviewText[] {
  const history = state.hits.get(uid) ?? []
  const windowNotes = history.filter((note) => newestTs - note.ts < windowSeconds && newestTs - note.ts >= 0)
  const oldest = windowNotes[0]?.ts ?? newestTs
  const prior = history.filter((note) => note.ts < oldest).slice(-threshold)
  return [...prior, ...windowNotes].map((note) => ({ msg_id: note.msgId, text: note.text }))
}

function remember(state: FilterState, msgId: string, nowMs: number): boolean {
  for (const [id, until] of state.seenUntil) {
    if (until <= nowMs) state.seenUntil.delete(id)
  }
  const until = state.seenUntil.get(msgId)
  if (until !== undefined && until > nowMs) return true
  state.seenUntil.set(msgId, nowMs + DEDUP_MS)
  return false
}

function blankRow(message: IncomingDanmu, extra: Partial<ClassifiedDanmu>): ClassifiedDanmu {
  return {
    message,
    duplicate: false,
    sendToModel: false,
    verdict: null,
    confidence: null,
    category: '',
    source: null,
    reason: '',
    spam: false,
    aiOpinion: '',
    reviewTexts: null,
    ...extra,
  }
}

function localPass(message: IncomingDanmu): Partial<ClassifiedDanmu> | null {
  if (isNoise(message.text, message.emoticonOnly)) {
    return {
      verdict: 'APPROVED',
      confidence: 'HIGH',
      category: 'noise',
      source: 'noise',
      reason: '没有字母或汉字',
    }
  }
  if (isVoteBallot(message.text) || isInterjection(message.text)) {
    const vote = isVoteBallot(message.text)
    return {
      verdict: 'APPROVED',
      confidence: 'HIGH',
      category: vote ? 'vote' : 'interjection',
      source: 'noise',
      reason: vote ? '投票口令' : '语气词',
    }
  }
  return null
}

function countSpam(
  state: FilterState,
  message: IncomingDanmu,
  context: FilterContext,
  rows: ClassifiedDanmu[],
  crossedAt: Map<string, ClassifiedDanmu>,
): boolean {
  const spam = noteSpam(state, message, context.windowSeconds, context.threshold)
  if (!spam.spam) return false
  const row = blankRow(message, {
    category: 'spam',
    source: 'local_rule',
    reason: '刷屏',
    spam: true,
  })
  rows.push(row)
  if (spam.crossed) crossedAt.set(message.uid, row)
  return true
}

function whitelisted(message: IncomingDanmu, context: FilterContext): boolean {
  if (message.isAdmin || message.isGuard) return true
  if (/^[1-9]\d*$/.test(context.anchorUid) && message.uid === context.anchorUid) return true
  if (/^[1-9]\d*$/.test(context.loginUid) && message.uid === context.loginUid) return true
  return context.whitelist.includes(message.uid)
}

export function classifyBatch(
  state: FilterState,
  messages: IncomingDanmu[],
  context: FilterContext,
): ClassifiedDanmu[] {
  const rows: ClassifiedDanmu[] = []
  const crossedAt = new Map<string, ClassifiedDanmu>()
  const fixedTexts = context.fixedTexts ?? []
  for (const message of messages) {
    if (remember(state, message.msg_id, context.nowMs)) {
      rows.push(blankRow(message, { duplicate: true, category: 'duplicate' }))
      continue
    }
    if (whitelisted(message, context)) {
      rows.push(
        blankRow(message, {
          verdict: 'APPROVED',
          confidence: 'HIGH',
          category: 'whitelist',
          source: 'whitelist',
          reason: '白名单或房管舰长',
        }),
      )
      continue
    }
    const passed = localPass(message)
    if (passed) {
      if (context.detectSpam !== false && countSpam(state, message, context, rows, crossedAt)) continue
      rows.push(blankRow(message, passed))
      continue
    }
    if (isFixedDanmu(message.text, fixedTexts)) {
      rows.push(
        blankRow(message, {
          verdict: 'APPROVED',
          confidence: 'HIGH',
          category: 'fixed',
          source: 'fixed',
          reason: '固定抽奖弹幕',
        }),
      )
      continue
    }
    if (isAd(message.text)) {
      rows.push(
        blankRow(message, {
          verdict: 'FLAGGED',
          confidence: 'MEDIUM',
          category: 'ad',
          source: 'local_rule',
          reason: '广告模板',
        }),
      )
      continue
    }
    if (context.detectSpam !== false && countSpam(state, message, context, rows, crossedAt)) continue
    rows.push(blankRow(message, { sendToModel: true, source: 'model' }))
  }
  for (const [uid, row] of crossedAt) {
    const newest = rows.reduce((ts, item) => (item.message.uid === uid ? Math.max(ts, item.message.ts) : ts), row.message.ts)
    row.reviewTexts = spamReviewPack(state, uid, newest, context.windowSeconds, context.threshold)
  }
  return rows
}

export const FLUSH_MAX = 50
export const FLUSH_MIN = 10
export const FLUSH_MS = 10_000

export function shouldFlush(count: number, ageMs: number): boolean {
  if (count >= FLUSH_MAX) return true
  return count >= FLUSH_MIN && ageMs >= FLUSH_MS
}
