import type { GuardConfig } from '../dsh/config.ts'
import { readUsage, usageDetail, type TokenUsage } from './cost.ts'
import { attachHint } from './error-hint.ts'
import { logInfo } from '../dsh/redact.ts'

interface LlmChunk {
  type?: string
  text?: string
  reason?: { kind?: string; failure?: { message?: string } }
}

interface LlmLike {
  listProviders?: () => unknown
  listModels?: (provider: string) => Promise<unknown>
  stream: (options: {
    provider: string
    model: string
    system: string
    messages: Array<{ role: 'user'; content: Array<{ type: 'text'; text: string }> }>
    temperature: number
  }) => AsyncIterable<LlmChunk>
}

function providerId(item: unknown): string | null {
  if (!item || typeof item !== 'object') return null
  const record = item as Record<string, unknown>
  for (const key of ['id', 'provider', 'name']) {
    if (typeof record[key] === 'string' && record[key] !== '') return record[key]
  }
  return null
}

function modelId(item: unknown): string | null {
  if (!item || typeof item !== 'object') return null
  const id = (item as { id?: unknown }).id
  return typeof id === 'string' && id !== '' ? id : null
}

export function hostUserMessage(text: string): { role: 'user'; content: Array<{ type: 'text'; text: string }> } {
  return { role: 'user', content: [{ type: 'text', text }] }
}

function logLine(level: 'info' | 'warn', line: string): void {
  const redacted = line.replace(/SESSDATA|bili_jct|\btoken\b/gi, '[redacted]')
  logInfo(`${level} ${level === 'warn' ? attachHint('ds', redacted) : redacted}`)
}

export interface LlmReport {
  text: string
  usage: TokenUsage | null
  provider: string
  model: string
}

export async function resolveLlmRoute(
  llm: unknown,
  config: Pick<GuardConfig, 'provider' | 'model'>,
): Promise<{ provider: string; model: string }> {
  if (!llm || typeof llm !== 'object' || typeof (llm as LlmLike).stream !== 'function') {
    throw new Error('model route unavailable')
  }
  const client = llm as LlmLike
  let provider = config.provider
  let model = config.model
  if (provider === '' && client.listProviders) {
    const listed = await client.listProviders()
    const items = Array.isArray(listed) ? listed : []
    const ids = items.map(providerId).filter((id): id is string => id !== null)
    provider = ids.find((id) => /deepseek/i.test(id)) ?? ids[0] ?? ''
  }
  if (model === '' && provider !== '' && client.listModels) {
    const listed = await client.listModels(provider)
    const items = Array.isArray(listed) ? listed : []
    model = items.map(modelId).find((id): id is string => id !== null) ?? ''
  }
  if (provider === '' || model === '') throw new Error('model route unavailable')
  return { provider, model }
}

export async function completeWithLlm(
  llm: unknown,
  config: GuardConfig,
  system: string,
  user: string,
  temperature: number,
): Promise<LlmReport> {
  const { provider, model } = await resolveLlmRoute(llm, config)
  const client = llm as LlmLike
  logLine('info', `llm stream provider=${provider} model=${model} chars=${user.length}`)
  let text = ''
  let finish = 'missing'
  let usage: TokenUsage | null = null
  try {
    const stream = client.stream({
      provider,
      model,
      system,
      messages: [hostUserMessage(user)],
      temperature,
    })
    for await (const chunk of stream) {
      const read = readUsage(chunk)
      if (read) usage = read
      if (chunk.type === 'text-delta' && typeof chunk.text === 'string') text += chunk.text
      if (chunk.type !== 'finish') continue
      finish = chunk.reason?.kind ?? 'stop'
      if (finish === 'error' || finish === 'aborted') {
        const detail = chunk.reason?.failure?.message ?? finish
        logLine('warn', `llm finish kind=${finish} failure=${detail}`)
        throw new Error(`model completion failed: ${detail}`)
      }
    }
  } catch (error) {
    if (error instanceof Error && error.message.startsWith('model completion failed')) throw error
    const message = error instanceof Error ? error.message : 'stream threw'
    logLine('warn', `llm stream threw ${message}`)
    throw error instanceof Error ? error : new Error(message)
  }
  const spent = usage ? usage.totalTokens : 0
  const detail = usage ? usageDetail(usage, Date.now()) : 'usage=missing'
  logLine('info', `llm finish kind=${finish} chars=${text.length} tokens=${spent} ${detail}`)
  return { text, usage, provider, model }
}
