import type { GuardConfig } from './config.ts'

interface LlmChunk {
  type?: string
  text?: string
  reason?: { kind?: string }
}

interface LlmLike {
  listProviders?: () => unknown
  listModels?: (provider: string) => Promise<unknown>
  stream: (options: {
    provider: string
    model: string
    system: string
    messages: Array<{ role: 'user'; content: string }>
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

export async function completeWithLlm(
  llm: unknown,
  config: GuardConfig,
  system: string,
  user: string,
  temperature: number,
): Promise<string> {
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
  let text = ''
  const stream = client.stream({
    provider,
    model,
    system,
    messages: [{ role: 'user', content: user }],
    temperature,
  })
  for await (const chunk of stream) {
    if (chunk.type === 'text-delta' && typeof chunk.text === 'string') text += chunk.text
    if (chunk.type === 'finish' && (chunk.reason?.kind === 'error' || chunk.reason?.kind === 'aborted')) {
      throw new Error('model completion failed')
    }
  }
  return text
}
