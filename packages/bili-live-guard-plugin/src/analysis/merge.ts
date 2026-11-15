import type { Confidence, Verdict } from '../collector/filter.ts'

export interface VerdictPiece {
  msgId: string
  uid: number
  ts: number
  text: string
  verdict: Verdict
  confidence: Confidence
  category: string
  source: string
  reason: string
}

export interface MergedVerdict {
  uid: number
  verdict: Verdict
  confidence: Confidence
  category: string
  source: string
  reason: string
  msgIds: string[]
  texts: string[]
  windowStart: number
  windowEnd: number
}

const verdictRank: Record<Verdict, number> = { REMOVED: 3, FLAGGED: 2, APPROVED: 1 }
const confidenceRank: Record<Confidence, number> = { HIGH: 3, MEDIUM: 2, LOW: 1 }

export function mergeByUser(pieces: VerdictPiece[]): MergedVerdict[] {
  const groups = new Map<number, VerdictPiece[]>()
  for (const piece of pieces) {
    const list = groups.get(piece.uid) ?? []
    list.push(piece)
    groups.set(piece.uid, list)
  }
  const merged: MergedVerdict[] = []
  for (const [uid, list] of groups) {
    let verdictFrom = list[0]!
    let confidenceFrom = list[0]!
    for (const item of list) {
      if (verdictRank[item.verdict] > verdictRank[verdictFrom.verdict]) verdictFrom = item
      if (confidenceRank[item.confidence] > confidenceRank[confidenceFrom.confidence]) confidenceFrom = item
    }
    const stamps = list.map((item) => item.ts)
    merged.push({
      uid,
      verdict: verdictFrom.verdict,
      confidence: confidenceFrom.confidence,
      category: verdictFrom.category,
      source: verdictFrom.source,
      reason: verdictFrom.reason,
      msgIds: list.map((item) => item.msgId),
      texts: list.map((item) => item.text),
      windowStart: Math.min(...stamps),
      windowEnd: Math.max(...stamps),
    })
  }
  return merged
}
