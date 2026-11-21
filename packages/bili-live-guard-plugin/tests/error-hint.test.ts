import assert from 'node:assert/strict'
import test from 'node:test'
import { attachHint, explainFailure } from '../src/analysis/error-hint.ts'

test('danmu risk-control code includes the cause and what to do', () => {
  const line = attachHint('danmu', '弹幕配置请求失败 Failed to get danmu conf: -352 风控')
  assert.match(line, /〔-352〕原因：/)
  assert.match(line, /风控/)
  assert.match(line, /处理：/)
  assert.match(line, /Referer/)
})

test('room self-ban and ds auth codes stay on their own lists', () => {
  assert.match(explainFailure('room', '禁言 7：不能禁言自己哦 (100004)'), /〔100004〕/)
  assert.match(explainFailure('ds', 'model completion failed: status code 401'), /〔401〕/)
  assert.match(explainFailure('ds', 'model route unavailable'), /〔route〕/)
  assert.equal(explainFailure('danmu', 'room=3493270642493770 elapsed=500ms'), '')
})

test('an already-cleared unban does not reuse the self-ban hint', () => {
  const line = explainFailure('room', '解禁 42：用户已被撤销禁言啦 (100004)')
  assert.equal(line.includes('不能禁言自己'), false)
  assert.equal(line.includes('登录 UID'), false)
})

test('a line that already explains itself is left unchanged', () => {
  const line = '失败 〔-352〕原因：风控 处理：重试'
  assert.equal(attachHint('danmu', line), line)
})
