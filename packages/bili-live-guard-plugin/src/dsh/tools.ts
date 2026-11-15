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

export interface GuardTools {
  banUser(uid: number, duration?: BanDuration): Promise<{ ok: boolean; message: string }>
  unbanUser(uid: number): Promise<{ ok: boolean; message: string }>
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

function uidOf(value: unknown): number | null {
  const uid = typeof value === 'number' ? value : Number(value)
  return Number.isSafeInteger(uid) && uid > 0 ? uid : null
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
          uid: { type: 'integer', description: '要禁言的用户 UID' },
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
        properties: { uid: { type: 'integer', description: '要解禁的用户 UID' } },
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
