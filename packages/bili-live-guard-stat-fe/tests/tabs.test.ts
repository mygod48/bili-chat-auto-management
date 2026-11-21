import assert from 'node:assert/strict'
import test from 'node:test'
import { roomTabLabel, tabNeedsWarning } from '../src/format.ts'

test('room tabs use the preset, anchor name, and room id', () => {
  assert.equal(roomTabLabel('晚间场', '阿测试', 321), '[晚间场](阿测试 321)')
  assert.equal(roomTabLabel('晚间场', '  ', 0), '[晚间场](未知主播 —)')
})

test('a warning is only for another room with a newer alert', () => {
  assert.equal(tabNeedsWarning(false, 4, 3), true)
  assert.equal(tabNeedsWarning(true, 4, 3), false)
  assert.equal(tabNeedsWarning(false, 3, 3), false)
})
