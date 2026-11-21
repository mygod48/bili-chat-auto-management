import assert from 'node:assert/strict'
import test from 'node:test'
import { DEFAULT_CONFIG } from '../src/dsh/config.ts'
import { completeWithLlm, resolveLlmRoute } from '../src/analysis/llm.ts'
import { setLogSink } from '../src/dsh/redact.ts'

test('host completion sends text parts and keeps the finish failure', async () => {
  let messages: unknown
  const llm = {
    stream(options: { messages: unknown }) {
      messages = options.messages
      return (async function* () {
        yield { type: 'finish', reason: { kind: 'error', failure: { message: 'provider rejected the request' } } }
      })()
    },
  }
  await assert.rejects(
    () => completeWithLlm(llm, { ...DEFAULT_CONFIG, provider: 'deepseek-official', model: 'deepseek-flash' }, 'sys', '禁言 1', 0.2),
    /provider rejected the request/,
  )
  assert.deepEqual(messages, [{ role: 'user', content: [{ type: 'text', text: '禁言 1' }] }])
})

test('an empty model name uses the first model on the provider', async () => {
  const route = await resolveLlmRoute(
    {
      stream() {
        return (async function* () {})()
      },
      async listModels() {
        return [{ id: 'deepseek-v4-flash' }, { id: 'deepseek-chat' }]
      },
    },
    { ...DEFAULT_CONFIG, provider: 'deepseek', model: '' },
  )
  assert.equal(route.model, 'deepseek-v4-flash')
  assert.equal(route.provider, 'deepseek')
})

test('each completion logs prompt, output, cache hit, and cost', async () => {
  const lines: string[] = []
  setLogSink((line) => lines.push(line))
  try {
    await completeWithLlm(
      {
        stream() {
          return (async function* () {
            yield { type: 'text-delta', text: '[]' }
            yield {
              type: 'finish',
              reason: { kind: 'stop' },
              usage: { inputTokens: 200, outputTokens: 40, cacheReadTokens: 800, cacheWriteTokens: 0 },
            }
          })()
        },
      },
      { ...DEFAULT_CONFIG, provider: 'deepseek', model: 'deepseek-flash' },
      'sys',
      '[]',
      0.2,
    )
  } finally {
    setLogSink(null)
  }
  const usage = lines.find((line) => line.includes('cacheHit=')) ?? ''
  assert.match(usage, /prompt=1000/)
  assert.match(usage, /output=40/)
  assert.match(usage, /cacheHit=800/)
  assert.match(usage, /cacheMiss=200/)
  assert.match(usage, /cacheWrite=0/)
  assert.match(usage, /hitRate=80%/)
  assert.match(usage, /cny=/)
  assert.match(usage, /peak=/)
})
