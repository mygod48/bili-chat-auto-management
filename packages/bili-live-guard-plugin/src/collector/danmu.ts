import { biliId, isPositiveId } from 'bili-live-guard-typings'
import type { IncomingDanmu } from './filter.ts'

function asRecord(value: unknown): Record<string, unknown> | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
  return value as Record<string, unknown>
}

function positive(value: unknown): string | null {
  const id = biliId(value)
  return isPositiveId(id) ? id : null
}

function unwrap(payload: unknown): Record<string, unknown> | null {
  const record = asRecord(payload)
  if (!record) return null
  if (typeof record.cmd === 'string') return record
  return asRecord(record.data)
}

export function parseDanmu(payload: unknown, nowMs = Date.now()): IncomingDanmu | null {
  const data = unwrap(payload)
  if (!data || data.cmd !== 'DANMU_MSG' || !Array.isArray(data.info)) return null
  const info = data.info
  const text = typeof info[1] === 'string' ? info[1].slice(0, 200) : ''
  const user = Array.isArray(info[2]) ? info[2] : []
  const uid = positive(user[0])
  if (uid === null) return null
  const head = Array.isArray(info[0]) ? info[0] : []
  let msgId = ''
  let emoticonOnly = false
  let extraAdmin = false
  let extraGuard = false
  let medalLevel = medalLevelOf(Array.isArray(info[3]) ? info[3][0] : undefined)
  const holder = asRecord(head[15])
  if (holder && typeof holder.extra === 'string') {
    try {
      const extra = asRecord(JSON.parse(holder.extra))
      if (extra && typeof extra.id_str === 'string') msgId = extra.id_str.slice(0, 128)
      if (extra?.emoticon && typeof extra.emoticon === 'object') emoticonOnly = true
      const extraUser = asRecord(extra?.user)
      if (extraUser?.manager === 1) extraAdmin = true
      if (typeof extraUser?.guard_level === 'number' && extraUser.guard_level > 0) extraGuard = true
      if (medalLevel === undefined) medalLevel = medalLevelOf(asRecord(extraUser?.medal)?.level)
    } catch {
      msgId = ''
    }
  }
  const rawTs = typeof head[4] === 'number' ? head[4] : nowMs
  const ts = rawTs > 10_000_000_000 ? rawTs / 1000 : rawTs
  if (msgId === '') msgId = `${uid}:${Math.floor(ts)}:${text}`.slice(0, 128)
  return {
    msg_id: msgId,
    uid,
    uname: typeof user[1] === 'string' ? user[1].slice(0, 64) : '',
    text,
    ts,
    isAdmin: user[2] === 1 || extraAdmin,
    isGuard: (typeof info[7] === 'number' && info[7] > 0) || extraGuard,
    emoticonOnly,
    ...(medalLevel === undefined ? {} : { medalLevel }),
  }
}

function medalLevelOf(value: unknown): number | undefined {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > 40) return undefined
  return value
}
