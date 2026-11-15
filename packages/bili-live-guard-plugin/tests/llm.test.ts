import assert from 'node:assert/strict'
import test from 'node:test'
import { DEFAULT_CONFIG } from '../src/dsh/config.ts'
import { completeWithLlm } from '../src/analysis/llm.ts'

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
