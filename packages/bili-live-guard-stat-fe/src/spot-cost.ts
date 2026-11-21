import Big from 'big.js'

export const SPOT_SYSTEM_CHARS = 379
export const SPOT_POLICY_PREFIX = '\n管理员补充的禁言尺度如下。和上面冲突时，以这段补充为准：\n'
export const OUTPUT_TOKENS_PER_ROW = 70

const FLASH_INPUT = 1
const FLASH_CACHE_READ = 0.02
const FLASH_CACHE_WRITE = 1
const FLASH_OUTPUT = 4

export interface SpotUsage {
  inputTokens: number
  outputTokens: number
  cacheReadTokens: number
  cacheWriteTokens: number
  totalTokens: number
}

export interface SpotEstimate {
  requested: number
  available: number
  sampled: number
  inputTokens: number
  outputTokens: number
  totalTokens: number
  cny: number
  peak: boolean
}

export function roughTokens(text: string): number {
  let sum = 0
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0
    const cjk = (code >= 0x3400 && code <= 0x9fff) || (code >= 0xf900 && code <= 0xfaff)
    sum += cjk ? 0.6 : 0.3
  }
  return Math.ceil(sum)
}

export function deepseekPeak(timeMs: number): boolean {
  const date = new Date(timeMs)
  const day = date.getUTCDay()
  if (day === 0 || day === 6) return false
  const hour = date.getUTCHours() + date.getUTCMinutes() / 60
  return (hour >= 1 && hour < 4) || (hour >= 6 && hour < 10)
}

const TOKEN_MILLION = '1000000'

export function flashCost(usage: SpotUsage, timeMs: number): { cny: number; peak: boolean } {
  const peak = deepseekPeak(timeMs)
  let cny = new Big(usage.inputTokens)
    .div(TOKEN_MILLION)
    .times(String(FLASH_INPUT))
    .plus(new Big(usage.cacheReadTokens).div(TOKEN_MILLION).times(String(FLASH_CACHE_READ)))
    .plus(new Big(usage.cacheWriteTokens).div(TOKEN_MILLION).times(String(FLASH_CACHE_WRITE)))
    .plus(new Big(usage.outputTokens).div(TOKEN_MILLION).times(String(FLASH_OUTPUT)))
  if (peak) cny = cny.times(2)
  return { cny: cny.toNumber(), peak }
}

function finiteAmount(value: number): Big | null {
  if (!Number.isFinite(value)) return null
  return new Big(value)
}

function elapsedMs(startedAt: number, now: number): Big | null {
  if (!Number.isFinite(startedAt) || startedAt <= 0 || !Number.isFinite(now)) return null
  const elapsed = new Big(now).minus(startedAt)
  return elapsed.lt(1000) ? new Big(1000) : elapsed
}

function tokenRate(totalTokens: number, startedAt: number, now: number): Big | null {
  if (!Number.isFinite(totalTokens) || totalTokens <= 0) return null
  const elapsed = elapsedMs(startedAt, now)
  if (!elapsed) return null
  return new Big(totalTokens).times(60000).div(elapsed)
}

function cnyRate(cny: number, startedAt: number, now: number): Big | null {
  if (!Number.isFinite(cny) || cny <= 0) return null
  const elapsed = elapsedMs(startedAt, now)
  if (!elapsed) return null
  return new Big(cny).times(3600000).div(elapsed)
}

function compactAmount(value: Big): string | null {
  const abs = value.abs()
  if (abs.gt(TOKEN_MILLION)) return `${value.div(TOKEN_MILLION).toFixed(1, Big.roundDown)} M`
  if (abs.gt('1000')) return `${value.div('1000').toFixed(1, Big.roundDown)} K`
  return null
}

export function tokensPerMinute(totalTokens: number, startedAt: number, now: number): number {
  return tokenRate(totalTokens, startedAt, now)?.toNumber() ?? 0
}

export function cnyPerHour(cny: number, startedAt: number, now: number): number {
  return cnyRate(cny, startedAt, now)?.toNumber() ?? 0
}

export function formatCnyCeil(cny: number, digits: number, unit = 'CNY'): string {
  const amount = finiteAmount(cny)
  if (!amount) return '金额未知'
  const places = Math.max(0, Math.min(8, Math.floor(digits)))
  const value = amount.lt(0) ? new Big(0) : amount
  return `${value.toFixed(places, Big.roundUp)} ${unit}`
}

export function formatTokenRate(totalTokens: number, startedAt: number, now: number): string {
  const rate = tokenRate(totalTokens, startedAt, now)
  if (!rate) return '0'
  return compactAmount(rate) ?? formatTokens(rate.toNumber())
}

export function formatHourlySpend(cny: number, startedAt: number, now: number): string {
  const rate = cnyRate(cny, startedAt, now) ?? new Big(0)
  const compact = compactAmount(rate)
  if (compact) return `${compact} CNY/h`
  return `${rate.toFixed(2, Big.roundUp)} CNY/h`
}

export function formatTotalSpend(cny: number): string {
  const amount = finiteAmount(cny)
  if (!amount) return '金额未知'
  const value = amount.lt(0) ? new Big(0) : amount
  const compact = compactAmount(value)
  if (compact) return `${compact} CNY`
  return `${value.toFixed(4, Big.roundUp)} CNY`
}

export function formatTokens(value: number): string {
  const amount = finiteAmount(value)
  if (!amount || amount.lt(0)) return '0'
  return amount.round(0, Big.roundHalfUp).toNumber().toLocaleString('zh-CN')
}

export function cacheHitPercent(hitTokens: number, promptTokens: number): number {
  if (!Number.isFinite(hitTokens) || !Number.isFinite(promptTokens) || promptTokens <= 0 || hitTokens < 0) return 0
  return new Big(hitTokens).times(100).div(promptTokens).round(0, Big.roundHalfUp).toNumber()
}

export function averageCacheHit(hitTokens: number, calls: number): number {
  if (!Number.isFinite(hitTokens) || !Number.isFinite(calls) || calls <= 0 || hitTokens < 0) return 0
  return new Big(hitTokens).div(calls).round(0, Big.roundHalfUp).toNumber()
}

export function formatCacheHitRate(hitTokens: number, promptTokens: number): string {
  return `${cacheHitPercent(hitTokens, promptTokens)}%`
}

export function formatAverageCacheHit(hitTokens: number, calls: number): string {
  return `${formatTokens(averageCacheHit(hitTokens, calls))} tokens`
}

export function formatCny(cny: number): string {
  const amount = finiteAmount(cny)
  if (!amount) return '金额未知'
  const digits = !amount.eq(0) && amount.abs().lt('0.01') ? 6 : 4
  return `${amount.toFixed(digits)} CNY`
}

function tokenText(value: number): string {
  return `${formatTokens(value)} tokens`
}

function instructionChars(policy: string): number {
  const extra = policy.trim().slice(0, 8000)
  if (extra === '') return SPOT_SYSTEM_CHARS
  return SPOT_SYSTEM_CHARS + SPOT_POLICY_PREFIX.length + extra.length
}

export function estimateSpotCheck(input: {
  rows: Array<{ text: string }>
  count: number
  policy: string
  now?: number
}): SpotEstimate {
  const requested = Math.min(100, Math.max(1, Math.floor(input.count) || 1))
  const available = input.rows.length
  const sample = input.rows.slice(-requested)
  const user = JSON.stringify(sample.map((item, index) => ({ msg_id: String(index + 1), text: item.text.slice(0, 200) })))
  const inputTokens = Math.ceil(instructionChars(input.policy) * 0.6) + roughTokens(user)
  const outputTokens = sample.length * OUTPUT_TOKENS_PER_ROW
  const now = input.now ?? Date.now()
  const usage: SpotUsage = {
    inputTokens,
    outputTokens,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
    totalTokens: inputTokens + outputTokens,
  }
  const cost = flashCost(usage, now)
  return {
    requested,
    available,
    sampled: sample.length,
    inputTokens,
    outputTokens,
    totalTokens: usage.totalTokens,
    cny: cost.cny,
    peak: cost.peak,
  }
}

export function verdictLabel(verdict: string): string {
  if (verdict === 'APPROVED') return '通过'
  if (verdict === 'FLAGGED') return '警告'
  if (verdict === 'BANNED') return '封禁'
  return '未能解析'
}

export function spentText(usage: SpotUsage, cny: number, peak: boolean): string {
  const cache =
    usage.cacheReadTokens > 0 || usage.cacheWriteTokens > 0
      ? `缓存命中 ${tokenText(usage.cacheReadTokens)}，缓存写入 ${tokenText(usage.cacheWriteTokens)}，`
      : ''
  const band = peak ? '按高峰单价（2 倍）计算。' : '按空闲单价计算。'
  return `消耗 ${tokenText(usage.totalTokens)}：输入 ${tokenText(usage.inputTokens)}，${cache}输出 ${tokenText(usage.outputTokens)}。金额 ${formatCny(cny)}。${band}`
}

export function estimateText(estimate: SpotEstimate): string {
  if (estimate.available === 0) return '当前运行时里还没有弹幕，无法估算开销。'
  const scope =
    estimate.sampled < estimate.requested
      ? `运行时里目前有 ${formatTokens(estimate.available)} 条，将检查其中最近的 ${formatTokens(estimate.sampled)} 条。`
      : `将检查最近 ${formatTokens(estimate.sampled)} 条。`
  const band = estimate.peak ? '当前处于高峰时段，已按 2 倍单价估算。' : '当前按空闲单价估算。'
  return `${scope}预计约 ${tokenText(estimate.totalTokens)}，其中输入约 ${tokenText(estimate.inputTokens)}，输出约 ${tokenText(estimate.outputTokens)}，金额约 ${formatCny(estimate.cny)}。估算按未命中缓存计算。${band}`
}
