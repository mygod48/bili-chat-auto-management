import { readModelItems } from './model-output.ts'

export interface SpotSample {
  msgId: string
  uid: string
  uname: string
  text: string
}

export interface SpotRow {
  uid: string
  uname: string
  text: string
  verdict: string
  reason: string
}

export function latestDanmu<T>(rows: T[], count: number): T[] {
  const limit = Math.min(100, Math.max(0, Math.floor(count)))
  if (limit === 0 || rows.length === 0) return []
  return rows.slice(-limit)
}

export function spotRows(sample: SpotSample[], raw: string): SpotRow[] {
  const byId = new Map(readModelItems(raw).map((item) => [item.msg_id, item]))
  return sample.map((row) => {
    const item = byId.get(row.msgId)
    if (!item) {
      return {
        uid: row.uid,
        uname: row.uname,
        text: row.text,
        verdict: '',
        reason: '模型没有给出这一条的原因',
      }
    }
    return {
      uid: row.uid,
      uname: row.uname,
      text: row.text,
      verdict: item.verdict,
      reason: item.reason || item.category || '没有详细原因',
    }
  })
}
