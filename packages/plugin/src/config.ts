import Schema from '@deepseek-ai/schemastery'

export interface GuardConfig {
  anchor_uid: number
  spam_window_seconds: number
  spam_msg_count_threshold: number
  auto_ban_enabled: boolean
  ban_rate_limit_per_min: number
  ban_hour: number
  whitelist_uids: number[]
  temperature: number
  provider: string
  model: string
}

export interface PluginConfig extends GuardConfig {
  open_stats: '打开统计页'
}

export const DEFAULT_CONFIG: GuardConfig = {
  anchor_uid: 0,
  spam_window_seconds: 10,
  spam_msg_count_threshold: 5,
  auto_ban_enabled: false,
  ban_rate_limit_per_min: 10,
  ban_hour: 0,
  whitelist_uids: [],
  temperature: 0.2,
  provider: '',
  model: '',
}

function hiddenNumber(fallback: number, min: number, max: number) {
  return Schema.number().min(min).max(max).step(1).default(fallback).hidden()
}

export const Config = Schema.object({
  open_stats: Schema.const('打开统计页')
    .default('打开统计页')
    .role('link')
    .link('http://127.0.0.1:7001/')
    .description('打开统计页。7001 被占用时改为 7071。统计、开关和熔断恢复不在这张表单里。'),
  anchor_uid: hiddenNumber(0, 0, Number.MAX_SAFE_INTEGER).description('主播 UID'),
  spam_window_seconds: hiddenNumber(10, 1, 120).description('刷屏时间窗（秒）'),
  spam_msg_count_threshold: hiddenNumber(5, 1, 40).description('刷屏条数'),
  auto_ban_enabled: Schema.boolean().default(false).hidden().description('自动禁言'),
  ban_rate_limit_per_min: hiddenNumber(10, 1, 60).description('每分钟禁言请求上限'),
  ban_hour: Schema.number().step(1).default(0).hidden().description('仅 0 允许发送，请求 hour 固定为 0'),
  whitelist_uids: Schema.array(Schema.number()).default([]).hidden().description('白名单 UID'),
  temperature: Schema.number().min(0).max(1).step(0.1).default(0.2).hidden(),
  provider: Schema.string().default('').hidden(),
  model: Schema.string().default('').hidden(),
})

function finiteNumber(value: unknown, fallback: number, min: number, max: number): number {
  const parsed = typeof value === 'number' ? value : Number.NaN
  if (!Number.isFinite(parsed)) return fallback
  return Math.min(max, Math.max(min, parsed))
}

export function sanitizeConfig(input: unknown, base: GuardConfig = DEFAULT_CONFIG): GuardConfig {
  const record = typeof input === 'object' && input !== null ? (input as Record<string, unknown>) : {}
  const whitelistRaw = Array.isArray(record.whitelist_uids) ? record.whitelist_uids : base.whitelist_uids
  const whitelist: number[] = []
  for (const item of whitelistRaw) {
    if (whitelist.length >= 200) break
    if (typeof item === 'number' && Number.isSafeInteger(item) && item > 0) whitelist.push(item)
  }
  return {
    anchor_uid: finiteNumber(record.anchor_uid ?? base.anchor_uid, base.anchor_uid, 0, Number.MAX_SAFE_INTEGER),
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
    provider: typeof record.provider === 'string' ? record.provider.slice(0, 80) : base.provider,
    model: typeof record.model === 'string' ? record.model.slice(0, 80) : base.model,
  }
}

export function guardFromPlugin(config: GuardConfig): GuardConfig {
  return sanitizeConfig(config)
}
