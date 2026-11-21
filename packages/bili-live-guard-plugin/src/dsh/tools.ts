import { biliId, isPositiveId, type BiliId } from 'bili-live-guard-typings'
import { durationFromHours, type BanDuration } from '../analysis/ban.ts'
import { logInfo } from './redact.ts'

interface JsonSchemaObject {
  type: 'object'
  additionalProperties?: boolean
  required?: string[]
  properties: Record<string, unknown>
}

interface ToolRegistration {
  name: string
  description: string
  parameters: JsonSchemaObject
  output: {
    schema: JsonSchemaObject
    render: (args: unknown, value: unknown) => Array<{ type: 'text'; text: string }>
  }
  execute: (args: unknown) => Promise<unknown>
}

interface ToolRegistry {
  register: (definition: ToolRegistration) => unknown
}

interface HostContextLike {
  get?: (name: string) => unknown
  [key: string]: unknown
}

interface PolicyWrite {
  ok: boolean
  message: string
  policy: string
}

export interface GuardTools {
  banUser(uid: BiliId, duration?: BanDuration): Promise<{ ok: boolean; message: string }>
  unbanUser(uid: BiliId): Promise<{ ok: boolean; message: string }>
  getBanPolicy(anchorUid: BiliId): { ok: boolean; message: string; policy: string; usingDefault: boolean }
  getCurrentBanPolicy(): { ok: boolean; message: string; policy: string; usingDefault: boolean }
  setBanPolicy(anchorUid: BiliId, policy: string): { ok: boolean; message: string }
  saveBanPolicy(anchorUid: BiliId, policy: string): Promise<PolicyWrite>
  operateBanPolicy(anchorUid: BiliId, instruction: string): Promise<PolicyWrite>
  tidyBanPolicy(anchorUid: BiliId | null): Promise<PolicyWrite>
}

const TEXT_OUTPUT: JsonSchemaObject = {
  type: 'object',
  additionalProperties: false,
  properties: { text: { type: 'string' } },
}

function readTools(ctx: HostContextLike): ToolRegistry | undefined {
  try {
    const direct = ctx.tools
    if (direct && typeof (direct as ToolRegistry).register === 'function') return direct as ToolRegistry
  } catch {
    /* cordis throws when the service was not injected */
  }
  try {
    const viaGet = ctx.get?.('tools')
    if (viaGet && typeof (viaGet as ToolRegistry).register === 'function') return viaGet as ToolRegistry
  } catch {
    /* absent */
  }
  return undefined
}

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {}
}

function uidOf(value: unknown): BiliId | null {
  const uid = biliId(value)
  return isPositiveId(uid) ? uid : null
}

export function registerGuardTools(ctx: object, guard: GuardTools): number {
  const tools = readTools(ctx as HostContextLike)
  if (!tools) {
    logInfo('tools service is unavailable; ban tools were not registered')
    return 0
  }
  const definitions: ToolRegistration[] = [
    {
      name: 'bili_live_guard_ban_user',
      description: '在当前直播间禁言指定用户。hours 不填或 0 为本场，正整数为小时，-1 为永久。需要已同步的房管登录态。',
      parameters: {
        type: 'object',
        additionalProperties: false,
        required: ['uid'],
        properties: {
          uid: { type: 'string', description: '要禁言的用户 UID' },
          hours: { type: 'integer', description: '不填或 0 为本场；正整数为小时；-1 为永久。' },
        },
      },
      output: {
        schema: TEXT_OUTPUT,
        render: (_args, value) => [{ type: 'text', text: String(asRecord(value).text ?? '') }],
      },
      async execute(args) {
        const uid = uidOf(asRecord(args).uid)
        if (uid === null) return { text: 'uid 必须是正整数。' }
        const result = await guard.banUser(uid, durationFromHours(asRecord(args).hours))
        return { text: result.message }
      },
    },
    {
      name: 'bili_live_guard_unban_user',
      description: '解除当前直播间对指定用户的禁言。需要已同步的房管登录态。',
      parameters: {
        type: 'object',
        additionalProperties: false,
        required: ['uid'],
        properties: { uid: { type: 'string', description: '要解禁的用户 UID' } },
      },
      output: {
        schema: TEXT_OUTPUT,
        render: (_args, value) => [{ type: 'text', text: String(asRecord(value).text ?? '') }],
      },
      async execute(args) {
        const uid = uidOf(asRecord(args).uid)
        if (uid === null) return { text: 'uid 必须是正整数。' }
        const result = await guard.unbanUser(uid)
        return { text: result.message }
      },
    },
    {
      name: 'bili_live_guard_get_ban_policy',
      description: '读取某个主播当前的禁言策略。没有单独保存时返回默认尺度。主播用 UID 指定。',
      parameters: {
        type: 'object',
        additionalProperties: false,
        required: ['anchor_uid'],
        properties: {
          anchor_uid: { type: 'string', description: '主播 UID' },
        },
      },
      output: {
        schema: TEXT_OUTPUT,
        render: (_args, value) => [{ type: 'text', text: String(asRecord(value).text ?? '') }],
      },
      async execute(args) {
        const uid = uidOf(asRecord(args).anchor_uid)
        if (uid === null) return { text: 'anchor_uid 必须是正整数。' }
        const result = guard.getBanPolicy(uid)
        return { text: result.ok ? `${result.message}\n${result.policy}` : result.message }
      },
    },
    {
      name: 'bili_live_guard_set_ban_policy',
      description: '替换某个主播的完整禁言策略，写回该主播的预设，然后自动整理文字和语序。策略按 BANNED、FLAGGED、IGNORE 三段。BANNED 是高风险。',
      parameters: {
        type: 'object',
        additionalProperties: false,
        required: ['anchor_uid', 'policy'],
        properties: {
          anchor_uid: { type: 'string', description: '主播 UID' },
          policy: { type: 'string', description: '完整禁言策略' },
        },
      },
      output: {
        schema: TEXT_OUTPUT,
        render: (_args, value) => [{ type: 'text', text: String(asRecord(value).text ?? '') }],
      },
      async execute(args) {
        const record = asRecord(args)
        const uid = uidOf(record.anchor_uid)
        if (uid === null) return { text: 'anchor_uid 必须是正整数。' }
        const policy = typeof record.policy === 'string' ? record.policy : ''
        const result = await guard.saveBanPolicy(uid, policy)
        return { text: result.ok ? `${result.message}\n${result.policy}` : result.message }
      },
    },
    {
      name: 'bili_live_guard_operate_ban_policy',
      description: '操作特定主播的禁言规则。按 instruction 增删改该主播的规则，然后自动整理文字和语序，不改变含义。主播用 UID 指定。',
      parameters: {
        type: 'object',
        additionalProperties: false,
        required: ['anchor_uid', 'instruction'],
        properties: {
          anchor_uid: { type: 'string', description: '主播 UID' },
          instruction: { type: 'string', description: '要如何增删改规则' },
        },
      },
      output: {
        schema: TEXT_OUTPUT,
        render: (_args, value) => [{ type: 'text', text: String(asRecord(value).text ?? '') }],
      },
      async execute(args) {
        const record = asRecord(args)
        const uid = uidOf(record.anchor_uid)
        if (uid === null) return { text: 'anchor_uid 必须是正整数。' }
        const instruction = typeof record.instruction === 'string' ? record.instruction : ''
        const result = await guard.operateBanPolicy(uid, instruction)
        return { text: result.ok ? `${result.message}\n${result.policy}` : result.message }
      },
    },
    {
      name: 'bili_live_guard_get_current_ban_policy',
      description: '获取当前主播的禁言规则。只有一个正在监控的主播时返回该主播；有多个时按主播分别列出。',
      parameters: {
        type: 'object',
        additionalProperties: false,
        properties: {},
      },
      output: {
        schema: TEXT_OUTPUT,
        render: (_args, value) => [{ type: 'text', text: String(asRecord(value).text ?? '') }],
      },
      async execute() {
        const result = guard.getCurrentBanPolicy()
        return { text: result.ok ? `${result.message}\n${result.policy}` : result.message }
      },
    },
    {
      name: 'bili_live_guard_tidy_ban_policy',
      description: '优化整理禁言规则。只调整文字和语序，不改变含义。填写 anchor_uid 时整理该主播；不填时整理当前唯一正在监控的主播。',
      parameters: {
        type: 'object',
        additionalProperties: false,
        properties: {
          anchor_uid: { type: 'string', description: '主播 UID。不填则整理当前唯一主播。' },
        },
      },
      output: {
        schema: TEXT_OUTPUT,
        render: (_args, value) => [{ type: 'text', text: String(asRecord(value).text ?? '') }],
      },
      async execute(args) {
        const raw = asRecord(args).anchor_uid
        if (raw !== undefined && raw !== null && String(raw).trim() !== '' && uidOf(raw) === null) {
          return { text: 'anchor_uid 必须是正整数。' }
        }
        const result = await guard.tidyBanPolicy(uidOf(raw))
        return { text: result.ok ? `${result.message}\n${result.policy}` : result.message }
      },
    },
  ]
  let registered = 0
  for (const definition of definitions) {
    try {
      tools.register(definition)
      registered += 1
    } catch (error) {
      logInfo(`tool register failed ${definition.name}: ${error instanceof Error ? error.message : 'error'}`)
    }
  }
  return registered
}
