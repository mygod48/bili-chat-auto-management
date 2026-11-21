import Schema from '@deepseek-ai/schemastery'
import { POLICY_LIMIT } from '../analysis/prompt.ts'
import { biliId, isPositiveId, type BiliId } from 'bili-live-guard-typings'

export const DEFAULT_FIXED_DANMU = [
  '老板大气！点点红包抽礼物！',
  '老板大气！点点红包抽礼物',
  '老板大气，抽到红包就上舰！',
  '老板大气，抽到红包就上舰',
].join('\n')

const FIXED_DANMU_LIMIT = 4000

export interface GuardConfig {
  anchor_uid: BiliId
  spam_window_seconds: number
  spam_msg_count_threshold: number
  spam_only_when_live: boolean
  auto_ban_enabled: boolean
  ban_rate_limit_per_min: number
  ban_hour: number
  whitelist_uids: BiliId[]
  temperature: number
  anchor_profile: string
  ban_policy: string
  fixed_danmu: string
  provider: string
  model: string
}

export const DEFAULT_CONFIG: GuardConfig = {
  anchor_uid: '',
  spam_window_seconds: 10,
  spam_msg_count_threshold: 5,
  spam_only_when_live: false,
  auto_ban_enabled: false,
  ban_rate_limit_per_min: 10,
  ban_hour: 0,
  whitelist_uids: [],
  temperature: 0.2,
  anchor_profile: '',
  ban_policy: '',
  fixed_danmu: DEFAULT_FIXED_DANMU,
  provider: '',
  model: '',
}

function intField(fallback: number, min: number, max: number, description: string) {
  return Schema.number().min(min).max(max).step(1).default(fallback).description(description).volatile()
}

function biliIdSchema() {
  return Schema.union([
    Schema.string(),
    Schema.transform(Schema.number(), (value) => {
      if (!Number.isSafeInteger(value) || value < 0) throw new TypeError('expected a digit string')
      return String(value)
    }),
  ])
}

const volatileWrite = Symbol.for('cosmokit.volatile.write')

function unwrap(value: unknown): unknown {
  if (typeof value === 'object' && value !== null && volatileWrite in value) {
    const read = (value as unknown as { get?: () => unknown }).get
    if (typeof read === 'function') return unwrap(read())
  }
  if (Array.isArray(value)) return value.map((item) => unwrap(item))
  if (typeof value === 'object' && value !== null && Object.getPrototypeOf(value) === Object.prototype) {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, unwrap(item)]))
  }
  return value
}

export const Config = Schema.object({
  open_stats: Schema.string()
    .default('http://127.0.0.1:7001/')
    .role('link')
    .link('http://127.0.0.1:7001/')
    .description('打开统计页。7001 被占用时改为 7071。统计明细不放在这个表单里。')
    .volatile(),
  anchor_uid: biliIdSchema().default('').description('主播 UID').volatile(),
  spam_window_seconds: intField(10, 1, 120, '刷屏时间窗（秒）'),
  spam_msg_count_threshold: intField(5, 1, 40, '刷屏条数'),
  spam_only_when_live: Schema.boolean().default(false).description('只在主播开播时检测刷屏并禁言。开启后，主播下播时不计数，也不因刷屏禁言。').volatile(),
  anchor_profile: Schema.string()
    .role('textarea')
    .default('')
    .description('主播基本信息。修改禁言尺度时作为参考，不直接参与弹幕判定。')
    .volatile(),
  ban_policy: Schema.string().default('').description('禁言尺度。留空则只用默认尺度。').volatile(),
  fixed_danmu: Schema.string()
    .role('textarea')
    .default(DEFAULT_FIXED_DANMU)
    .description('固定抽奖弹幕。每行一条，空行和少于 5 个字的行会忽略，行首行尾空格和不可见字符会去掉。这些弹幕仍显示在弹幕列表，但不会送去 AI 审核，也不会计入刷屏。人气红包和上舰红包的口令已填在下面。天选时刻的口令由主播自定义，平台没有统一文案，需要的话按行加上。')
    .volatile(),
  advanced: Schema.object({
    auto_ban_enabled: Schema.boolean().default(false).description('自动禁言').volatile(),
    ban_rate_limit_per_min: intField(10, 1, 60, '每分钟禁言请求上限'),
    ban_hour: Schema.number().step(1).default(0).description('自动禁言只在 0 时发送，表示本场。管理员指令里的时长单独生效。').volatile(),
    whitelist_uids: Schema.array(biliIdSchema()).default([]).description('白名单 UID').volatile(),
    temperature: Schema.number().min(0).max(1).step(0.1).default(0.2).description('模型温度').volatile(),
  }).collapse().description('高级项'),
  provider: Schema.string().default('').hidden().description('模型路由'),
  model: Schema.string().default('').hidden().description('模型名称'),
})

function finiteNumber(value: unknown, fallback: number, min: number, max: number): number {
  const parsed = typeof value === 'number' ? value : Number.NaN
  if (!Number.isFinite(parsed)) return fallback
  return Math.min(max, Math.max(min, parsed))
}

export function sanitizeConfig(input: unknown, base: GuardConfig = DEFAULT_CONFIG): GuardConfig {
  const record = typeof input === 'object' && input !== null ? (input as Record<string, unknown>) : {}
  const whitelistRaw = Array.isArray(record.whitelist_uids) ? record.whitelist_uids : base.whitelist_uids
  const whitelist: BiliId[] = []
  for (const item of whitelistRaw) {
    if (whitelist.length >= 200) break
    const id = biliId(item)
    if (isPositiveId(id)) whitelist.push(id)
  }
  return {
    anchor_uid: biliId(record.anchor_uid ?? base.anchor_uid),
    spam_window_seconds: finiteNumber(
      record.spam_window_seconds ?? base.spam_window_seconds,
      base.spam_window_seconds,
      1,
      120,
    ),
    spam_msg_count_threshold: finiteNumber(
      record.spam_msg_count_threshold ?? base.spam_msg_count_threshold,
      base.spam_msg_count_threshold,
      1,
      40,
    ),
    spam_only_when_live:
      typeof record.spam_only_when_live === 'boolean' ? record.spam_only_when_live : base.spam_only_when_live,
    auto_ban_enabled:
      typeof record.auto_ban_enabled === 'boolean' ? record.auto_ban_enabled : base.auto_ban_enabled,
    ban_rate_limit_per_min: finiteNumber(
      record.ban_rate_limit_per_min ?? base.ban_rate_limit_per_min,
      base.ban_rate_limit_per_min,
      1,
      60,
    ),
    ban_hour: finiteNumber(record.ban_hour ?? base.ban_hour, base.ban_hour, -1, 720),
    whitelist_uids: whitelist,
    temperature: finiteNumber(record.temperature ?? base.temperature, base.temperature, 0, 1),
    anchor_profile: typeof record.anchor_profile === 'string' ? record.anchor_profile.slice(0, 2000) : base.anchor_profile,
    ban_policy: typeof record.ban_policy === 'string' ? record.ban_policy.slice(0, POLICY_LIMIT) : base.ban_policy,
    fixed_danmu: typeof record.fixed_danmu === 'string' ? record.fixed_danmu.slice(0, FIXED_DANMU_LIMIT) : base.fixed_danmu,
    provider: typeof record.provider === 'string' ? record.provider.slice(0, 80) : base.provider,
    model: typeof record.model === 'string' ? record.model.slice(0, 80) : base.model,
  }
}

export function guardFromPlugin(config: unknown): GuardConfig {
  const unwrapped = unwrap(config)
  const record = typeof unwrapped === 'object' && unwrapped !== null ? (unwrapped as Record<string, unknown>) : {}
  const advanced =
    typeof record.advanced === 'object' && record.advanced !== null
      ? (record.advanced as Record<string, unknown>)
      : {}
  return sanitizeConfig({ ...record, ...advanced })
}
