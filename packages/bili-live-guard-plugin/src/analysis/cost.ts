import Big from 'big.js'

export interface TokenUsage {
  inputTokens: number
  outputTokens: number
  cacheReadTokens: number
  cacheWriteTokens: number
  totalTokens: number
}

export interface FlashCost {
  cny: number
  peak: boolean
}

const FLASH_INPUT = 1
const FLASH_CACHE_READ = 0.02
const FLASH_CACHE_WRITE = 1
const FLASH_OUTPUT = 4

function numberField(record: Record<string, unknown>, keys: string[]): number | null {
  for (const key of keys) {
    const value = record[key]
    if (typeof value === 'number' && Number.isFinite(value) && value >= 0) return value
  }
  return null
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  return value as Record<string, unknown>
}

function usageBoxes(value: unknown): Record<string, unknown>[] {
  const record = asRecord(value)
  if (!record) return []
  const boxes = [record]
  const usage = asRecord(record.usage)
  if (usage) boxes.push(usage)
  const reason = asRecord(record.reason)
  if (reason) {
    boxes.push(reason)
    const nested = asRecord(reason.usage)
    if (nested) boxes.push(nested)
  }
  return boxes
}

function parseUsageBox(box: Record<string, unknown>): TokenUsage | null {
  const details = asRecord(box.prompt_tokens_details) ?? asRecord(box.input_tokens_details)
  const nativeInput = numberField(box, ['inputTokens', 'input_tokens'])
  const prompt = numberField(box, ['prompt_tokens', 'promptTokens'])
  const miss = numberField(box, ['prompt_cache_miss_tokens', 'uncachedInputTokens'])
  const output = numberField(box, ['outputTokens', 'output_tokens', 'completion_tokens', 'completionTokens'])
  let cacheRead = numberField(box, ['cacheReadTokens', 'cache_read_tokens', 'prompt_cache_hit_tokens']) ?? 0
  const cacheWrite = numberField(box, ['cacheWriteTokens', 'cache_write_tokens']) ?? 0
  if (details) cacheRead = numberField(details, ['cached_tokens', 'cacheReadTokens']) ?? cacheRead
  if (nativeInput === null && prompt === null && miss === null && output === null) return null
  let inputTokens = 0
  if (nativeInput !== null) inputTokens = nativeInput
  else if (miss !== null) inputTokens = miss
  else if (prompt !== null) {
    const uncached = new Big(prompt).minus(cacheRead)
    inputTokens = uncached.lt(0) ? 0 : uncached.toNumber()
  }
  const outputTokens = output ?? 0
  return {
    inputTokens,
    outputTokens,
    cacheReadTokens: cacheRead,
    cacheWriteTokens: cacheWrite,
    totalTokens: new Big(inputTokens).plus(outputTokens).plus(cacheRead).plus(cacheWrite).toNumber(),
  }
}

export function readUsage(value: unknown): TokenUsage | null {
  let found: TokenUsage | null = null
  for (const box of usageBoxes(value)) {
    const parsed = parseUsageBox(box)
    if (parsed) found = parsed
  }
  return found
}

export function deepseekPeak(timeMs: number): boolean {
  const date = new Date(timeMs)
  const day = date.getUTCDay()
  if (day === 0 || day === 6) return false
  const hour = date.getUTCHours() + date.getUTCMinutes() / 60
  return (hour >= 1 && hour < 4) || (hour >= 6 && hour < 10)
}

const TOKEN_MILLION = '1000000'

export function flashCny(usage: TokenUsage, timeMs: number): Big {
  const cny = new Big(usage.inputTokens)
    .div(TOKEN_MILLION)
    .times(String(FLASH_INPUT))
    .plus(new Big(usage.cacheReadTokens).div(TOKEN_MILLION).times(String(FLASH_CACHE_READ)))
    .plus(new Big(usage.cacheWriteTokens).div(TOKEN_MILLION).times(String(FLASH_CACHE_WRITE)))
    .plus(new Big(usage.outputTokens).div(TOKEN_MILLION).times(String(FLASH_OUTPUT)))
  return deepseekPeak(timeMs) ? cny.times(2) : cny
}

export function flashCost(usage: TokenUsage, timeMs: number): FlashCost {
  return { cny: flashCny(usage, timeMs).toNumber(), peak: deepseekPeak(timeMs) }
}

export function usageDetail(usage: TokenUsage, timeMs: number): string {
  const prompt = usage.inputTokens + usage.cacheReadTokens
  const percent = prompt <= 0 ? 0 : Math.round((usage.cacheReadTokens / prompt) * 100)
  const cost = flashCost(usage, timeMs)
  return `prompt=${prompt} output=${usage.outputTokens} cacheHit=${usage.cacheReadTokens} cacheMiss=${usage.inputTokens} cacheWrite=${usage.cacheWriteTokens} hitRate=${percent}% cny=${cost.cny} peak=${cost.peak}`
}
