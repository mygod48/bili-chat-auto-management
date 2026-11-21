import assert from 'node:assert/strict'
import test from 'node:test'
import { adminListUrl, parseAdminList, parseRoomInfo } from '../src/bilibili.ts'
import { readSessionCookies } from '../src/cookies.ts'
import { decideRole } from '../src/role.ts'

const shortRoom = {
  code: 0,
  data: { uid: 9617619, room_id: 5440, short_id: 1 },
}

test('get_info uses the returned room_id instead of the URL number', () => {
  const parsed = parseRoomInfo(shortRoom)
  assert.equal(parsed.ok, true)
  if (!parsed.ok) return
  assert.equal(parsed.room.roomId, '5440')
  assert.equal(parsed.room.shortId, '1')
  assert.notEqual(parsed.room.roomId, '1')
})

test('admin list uses the app-ucenter route that still exists', () => {
  const url = adminListUrl('42')
  assert.match(url, /\/xlive\/app-ucenter\/v1\/roomAdmin\/get_by_uid\?/)
  assert.equal(url.includes('/xlive/xuser/'), false)
  assert.match(url, /uid=42/)
})

test('get_by_uid reads roomid from the nested list and notices a short page', () => {
  const parsed = parseAdminList({
    code: 0,
    data: {
      page: { total_count: 2 },
      data: [{ roomid: 5440 }],
    },
  })
  assert.equal(parsed.ok, true)
  if (!parsed.ok) return
  assert.deepEqual(parsed.roomIds, ['5440'])
  assert.equal(parsed.complete, false)
})

test('role is anchor, admin, or none from the real room id', () => {
  const anchor = decideRole({
    loginUid: '9',
    anchorUid: '9',
    roomId: '5440',
    candidateId: '1',
    adminRoomIds: [],
    adminComplete: false,
    adminError: '房管列表失败',
  })
  assert.equal(anchor.ok && anchor.role, 'anchor')

  const admin = decideRole({
    loginUid: '8',
    anchorUid: '9',
    roomId: '5440',
    candidateId: '1',
    adminRoomIds: ['5440'],
    adminComplete: true,
    adminError: null,
  })
  assert.equal(admin.ok && admin.role, 'admin')
  if (admin.ok) assert.match(admin.basis, /5440/)

  const none = decideRole({
    loginUid: '8',
    anchorUid: '9',
    roomId: '5440',
    candidateId: '5440',
    adminRoomIds: ['100'],
    adminComplete: true,
    adminError: null,
  })
  assert.equal(none.ok && none.role, 'none')
})

test('a failed admin lookup does not become 无管理权限', () => {
  const decision = decideRole({
    loginUid: '8',
    anchorUid: '9',
    roomId: '5440',
    candidateId: '5440',
    adminRoomIds: [],
    adminComplete: false,
    adminError: '房管列表失败：-101',
  })
  assert.equal(decision.ok, false)
})

test('session cookies require SESSDATA, bili_jct, and a numeric uid', () => {
  const ok = readSessionCookies([
    { name: 'SESSDATA', value: 'sess' },
    { name: 'bili_jct', value: 'jct' },
    { name: 'DedeUserID', value: '42' },
  ])
  assert.equal(ok.ok && ok.loginUid, '42')
  assert.equal(readSessionCookies([{ name: 'DedeUserID', value: '42' }]).ok, false)
})
