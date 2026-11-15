import type { Confidence, Verdict } from '../collector/filter.ts'

export interface ModelItem {
  msg_id: string
  verdict: Verdict
  confidence: Confidence
  category: string
  reason: string
}

const verdicts = new Set<Verdict>(['REMOVED', 'FLAGGED', 'APPROVED'])
const confidences = new Set<Confidence>(['HIGH', 'MEDIUM', 'LOW'])

export function clipBytes(value: string, max = 2048): string {
  const buffer = Buffer.from(value)
  if (buffer.length <= max) return value
  return buffer.subarray(0, max).toString('utf8')
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
  return value as Record<string, unknown>
}

function soften(item: ModelItem): ModelItem {
  const uncertain = item.reason.trim() === '' || item.category.trim() === ''
  if (!uncertain) return item
  const verdict: Verdict = item.verdict === 'REMOVED' ? 'FLAGGED' : item.verdict
  const confidence: Confidence = item.confidence === 'HIGH' ? 'MEDIUM' : item.confidence
  return { ...item, verdict, confidence, category: item.category || 'uncertain', reason: item.reason || '拿不准' }
}

function readItem(value: unknown): ModelItem | null {
  const record = asRecord(value)
  if (!record || typeof record.msg_id !== 'string' || record.msg_id === '') return null
  if (typeof record.verdict !== 'string' || !verdicts.has(record.verdict as Verdict)) return null
  if (typeof record.confidence !== 'string' || !confidences.has(record.confidence as Confidence)) return null
  if (typeof record.category !== 'string' || typeof record.reason !== 'string') return null
  return soften({
    msg_id: record.msg_id,
    verdict: record.verdict as Verdict,
    confidence: record.confidence as Confidence,
    category: record.category.slice(0, 40),
    reason: record.reason.slice(0, 200),
  })
}

export function parseModelOutput(
  raw: string,
  expectedIds: string[],
): { ok: true; items: ModelItem[] } | { ok: false } {
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    const start = raw.indexOf('[')
    const end = raw.lastIndexOf(']')
    if (start === -1 || end <= start) return { ok: false }
    try {
      parsed = JSON.parse(raw.slice(start, end + 1))
    } catch {
      return { ok: false }
    }
  }
  if (!Array.isArray(parsed)) return { ok: false }
  const items: ModelItem[] = []
  for (const value of parsed) {
    const item = readItem(value)
    if (!item) return { ok: false }
    items.push(item)
  }
  const got = new Set(items.map((item) => item.msg_id))
  for (const id of expectedIds) {
    if (!got.has(id)) return { ok: false }
  }
  return { ok: true, items }
}

export function nextParseStreak(streak: number, ok: boolean): { streak: number; alert: boolean } {
  if (ok) return { streak: 0, alert: false }
  const next = streak + 1
  return { streak: next, alert: next === 3 }
}
