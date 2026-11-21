import { biliId, isPositiveId, parseBiliJson, type BiliId } from 'bili-live-guard-typings'
import { POLICY_LIMIT, renamePolicyLevels } from './prompt.ts'
import type { BanDuration } from './ban.ts'

export interface AdminTurn {
  role: 'user' | 'assistant'
  content: string
}

export interface AdminAction {
  op: 'ban' | 'unban'
  uid: BiliId
  duration: BanDuration
}

export interface AdminPolicyOp {
  op: 'get' | 'operate' | 'tidy'
  instruction: string
}

export const ADMIN_SYSTEM = `你是直播间管理员助手。根据管理员的命令决定是否禁言或解禁。
只输出一个 JSON 对象，不要输出其他文字：
{"reply":"给管理员看的一句话","actions":[{"op":"ban 或 unban","uid":"数字字符串","duration":{"kind":"session"}}]}
没有要执行的操作时 actions 用空数组。uid 必须是正整数。不要编造没有给出的 uid。
reply 只说明打算做什么，不要写成已经禁言或已经解禁。接口结果会另附在回复后面。
禁言的 duration.kind 只能是 session、hours 或 permanent。
session 表示本场直播。管理员没有指定时长时用 session。
hours 要带正整数 hours，表示多少小时。管理员说了分钟时，把分钟数除以 60 后向上取整写成 hours，并在 reply 里写明进位。
permanent 只在管理员明确要求永久禁言时使用。
解禁可以不带 duration。
还可以操作当前标签页这位主播的禁言规则。不要询问 UID，也不要改其他主播。
规则操作放在 policy，不要放进 actions。没有规则操作时不要输出 policy。
{"reply":"给管理员看的一句话","actions":[],"policy":{"op":"get"}}
{"reply":"给管理员看的一句话","actions":[],"policy":{"op":"operate","instruction":"要增删改的内容，保留管理员原意"}}
{"reply":"给管理员看的一句话","actions":[],"policy":{"op":"tidy"}}
get 是读取当前规则。operate 是按 instruction 修改当前规则。tidy 是只整理文字和语序。
reply 不要写成已经改完，也不要复述完整规则。接口结果会附在回复后面。`

export function adminSystem(policy: string): string {
  const extra = renamePolicyLevels(policy.replace(/SESSDATA|bili_jct|\btoken\b/gi, '[redacted]')).trim().slice(0, POLICY_LIMIT)
  if (extra === '') return ADMIN_SYSTEM
  return `${ADMIN_SYSTEM}\n当前禁言尺度补充如下。管理员的命令没有另外说明时，按这段尺度理解严重程度：\n${extra}`
}

function positiveInt(value: unknown): number | null {
  const parsed = typeof value === 'number' ? value : typeof value === 'string' && /^-?\d+$/.test(value) ? Number(value) : Number.NaN
  if (!Number.isSafeInteger(parsed)) return null
  return parsed
}

export function readBanDuration(value: unknown): BanDuration {
  const record = asRecord(value) ?? {}
  const nested = asRecord(record.duration)
  const source = nested ?? record
  if (source.kind === 'permanent' || source.permanent === true) return { kind: 'permanent' }
  const minutes = positiveInt(source.minutes)
  if (minutes !== null && minutes > 0) {
    return { kind: 'hours', hours: Math.min(720, Math.max(1, Math.ceil(minutes / 60))), roundedFromMinutes: minutes }
  }
  const hours = positiveInt(source.hours ?? source.hour)
  if (hours !== null && hours > 0) return { kind: 'hours', hours: Math.min(720, hours) }
  if (hours !== null && hours < 0) return { kind: 'permanent' }
  return { kind: 'session' }
}

export function adminMessages(history: AdminTurn[], command: string): Array<{ role: 'user' | 'assistant'; content: string }> {
  const prior = history
    .filter((item) => (item.role === 'user' || item.role === 'assistant') && typeof item.content === 'string')
    .slice(-6)
    .map((item) => ({ role: item.role, content: item.content.slice(0, 2000) }))
  return [...prior, { role: 'user', content: command.slice(0, 2000) }]
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
  return value as Record<string, unknown>
}

function readPolicyOp(value: unknown): AdminPolicyOp | null {
  const item = asRecord(value)
  if (!item) return null
  const op = item.op === 'get' || item.op === 'operate' || item.op === 'tidy' ? item.op : null
  if (!op) return null
  return { op, instruction: typeof item.instruction === 'string' ? item.instruction.slice(0, 2000) : '' }
}

export function parseAdminReply(raw: string): { reply: string; actions: AdminAction[]; policy: AdminPolicyOp | null } {
  let parsed: unknown
  try {
    parsed = parseBiliJson(raw)
  } catch {
    const start = raw.indexOf('{')
    const end = raw.lastIndexOf('}')
    if (start === -1 || end <= start) return { reply: raw.slice(0, 500), actions: [], policy: null }
    try {
      parsed = parseBiliJson(raw.slice(start, end + 1))
    } catch {
      return { reply: raw.slice(0, 500), actions: [], policy: null }
    }
  }
  const record = asRecord(parsed)
  if (!record) return { reply: raw.slice(0, 500), actions: [], policy: null }
  const reply = typeof record.reply === 'string' && record.reply.trim() !== '' ? record.reply.slice(0, 500) : '已收到。'
  const actions: AdminAction[] = []
  if (Array.isArray(record.actions)) {
    for (const value of record.actions) {
      const item = asRecord(value)
      if (!item) continue
      const op = item.op === 'ban' || item.op === 'unban' ? item.op : null
      const uid = biliId(item.uid)
      if (!op || !isPositiveId(uid)) continue
      actions.push({ op, uid, duration: op === 'ban' ? readBanDuration(item) : { kind: 'session' } })
    }
  }
  return { reply, actions, policy: readPolicyOp(record.policy) }
}
