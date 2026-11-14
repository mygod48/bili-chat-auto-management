export interface IncomingDanmu {
  msg_id: string
  uid: number
  uname: string
  text: string
  ts: number
  isAdmin: boolean
  isGuard: boolean
  emoticonOnly: boolean
}

export type Verdict = 'REMOVED' | 'FLAGGED' | 'APPROVED'
export type Confidence = 'HIGH' | 'MEDIUM' | 'LOW'

export interface ClassifiedDanmu {
  message: IncomingDanmu
  duplicate: boolean
  sendToModel: boolean
  verdict: Verdict | null
  confidence: Confidence | null
  category: string
  source: 'whitelist' | 'noise' | 'local_rule' | 'model' | null
  reason: string
  spam: boolean
}

export interface FilterState {
  seenUntil: Map<string, number>
  hits: Map<number, number[]>
}

export interface FilterContext {
  nowMs: number
  anchorUid: number
  loginUid: number
  whitelist: number[]
  windowSeconds: number
  threshold: number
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

export function isNoise(text: string, emoticonOnly: boolean): boolean {
  const trimmed = text.trim()
  if (trimmed === '' || emoticonOnly) return true
  if (/^\d+$/.test(trimmed)) return true
  const stripped = trimmed
    .replace(/\[[^\[\]\n]{1,12}\]/g, '')
    .replace(/\p{Extended_Pictographic}/gu, '')
    .replace(/[\s\p{P}\p{S}]+/gu, '')
  return stripped === ''
}

export function isAd(text: string): boolean {
  return AD_PATTERNS.some((pattern) => pattern.test(text))
}

export function noteSpam(
  state: FilterState,
  uid: number,
  tsSeconds: number,
  windowSeconds: number,
  threshold: number,
): { spam: boolean; count: number } {
  const kept = (state.hits.get(uid) ?? []).filter((ts) => tsSeconds - ts < windowSeconds && tsSeconds - ts >= 0)
  kept.push(tsSeconds)
  state.hits.set(uid, kept)
  return { spam: kept.length >= threshold, count: kept.length }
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

function whitelisted(message: IncomingDanmu, context: FilterContext): boolean {
  if (message.isAdmin || message.isGuard) return true
  if (context.anchorUid > 0 && message.uid === context.anchorUid) return true
  if (context.loginUid > 0 && message.uid === context.loginUid) return true
  return context.whitelist.includes(message.uid)
}

export function classifyBatch(
  state: FilterState,
  messages: IncomingDanmu[],
  context: FilterContext,
): ClassifiedDanmu[] {
  const rows: ClassifiedDanmu[] = []
  for (const message of messages) {
    if (remember(state, message.msg_id, context.nowMs)) {
      rows.push({
        message,
        duplicate: true,
        sendToModel: false,
        verdict: null,
        confidence: null,
        category: 'duplicate',
        source: null,
        reason: '',
        spam: false,
      })
      continue
    }
    if (whitelisted(message, context)) {
      rows.push({
        message,
        duplicate: false,
        sendToModel: false,
        verdict: 'APPROVED',
        confidence: 'HIGH',
        category: 'whitelist',
        source: 'whitelist',
        reason: '白名单或房管舰长',
        spam: false,
      })
      continue
    }
    if (isNoise(message.text, message.emoticonOnly)) {
      rows.push({
        message,
        duplicate: false,
        sendToModel: false,
        verdict: 'APPROVED',
        confidence: 'HIGH',
        category: 'noise',
        source: 'noise',
        reason: '纯表情或纯数字',
        spam: false,
      })
      continue
    }
    if (isAd(message.text)) {
      rows.push({
        message,
        duplicate: false,
        sendToModel: false,
        verdict: 'FLAGGED',
        confidence: 'MEDIUM',
        category: 'ad',
        source: 'local_rule',
        reason: '广告模板',
        spam: false,
      })
      continue
    }
    const spam = noteSpam(state, message.uid, message.ts, context.windowSeconds, context.threshold)
    if (spam.spam) {
      rows.push({
        message,
        duplicate: false,
        sendToModel: false,
        verdict: 'REMOVED',
        confidence: 'HIGH',
        category: 'spam',
        source: 'local_rule',
        reason: '刷屏',
        spam: true,
      })
      continue
    }
    rows.push({
      message,
      duplicate: false,
      sendToModel: true,
      verdict: null,
      confidence: null,
      category: '',
      source: 'model',
      reason: '',
      spam: false,
    })
  }
  return rows
}

export const FLUSH_MAX = 40
export const FLUSH_MS = 2000

export function shouldFlush(count: number, ageMs: number): boolean {
  return count >= FLUSH_MAX || (count > 0 && ageMs >= FLUSH_MS)
}
