import assert from 'node:assert/strict'
import test from 'node:test'
import { parseLiveRoomUrl } from '../src/room-url.ts'

test('accepts the three live room URL shapes and ignores the query', () => {
  assert.deepEqual(parseLiveRoomUrl('https://live.bilibili.com/123456'), {
    candidateId: '123456',
    url: 'https://live.bilibili.com/123456',
  })
  assert.equal(parseLiveRoomUrl('https://live.bilibili.com/123456?live_from=1')?.candidateId, '123456')
  assert.equal(parseLiveRoomUrl('https://live.bilibili.com/h5/123456#top')?.candidateId, '123456')
  assert.equal(parseLiveRoomUrl('https://live.bilibili.com/blanc/123456/')?.candidateId, '123456')
})

test('does not treat a non-room URL as a room id', () => {
  assert.equal(parseLiveRoomUrl('https://live.bilibili.com/'), null)
  assert.equal(parseLiveRoomUrl('https://live.bilibili.com/blackboard/'), null)
  assert.equal(parseLiveRoomUrl('http://live.bilibili.com/123456'), null)
  assert.equal(parseLiveRoomUrl('https://www.bilibili.com/123456'), null)
  assert.equal(parseLiveRoomUrl('https://live.bilibili.com/0123'), null)
  assert.equal(parseLiveRoomUrl('https://live.bilibili.com/123456/extra'), null)
})
