import assert from 'node:assert/strict'
import test from 'node:test'
import { fetchSilentPage, matchesBan, parseRoomBlock, parseSilentUser, SCAN_PAGE_SIZE } from '../src/analysis/silent-list.ts'

test('silent users split direct bans from danmaku bans', () => {
  const danmaku = parseSilentUser({
    tuid: 7,
    tname: 'alice',
    uid: 3,
    name: 'mod',
    ctime: '2026-11-15 10:00:00',
    id: 9,
    admin_level: 1,
    msg: '骂人',
  })
  assert.equal(danmaku?.kind, 'danmaku')
  assert.equal(danmaku?.text, '骂人')
  assert.equal(danmaku?.role, '房管')
  const direct = parseSilentUser({ tuid: 8, tname: 'bob', uid: 1, name: 'anchor', admin_level: 0, msg: '' })
  assert.equal(direct?.kind, 'direct')
  assert.equal(direct?.role, '主播')
  assert.equal(matchesBan(danmaku!, '骂人'), true)
  assert.equal(matchesBan(direct!, '不存在'), false)
})

test('a room block without a name is incomplete', () => {
  const named = parseRoomBlock({ cmd: 'ROOM_BLOCK_MSG', data: { uid: 4, uname: 'cara', operator: 2 } })
  assert.equal(named?.complete, true)
  assert.equal(named?.role, '主播')
  const bare = parseRoomBlock({ data: { uid: 5 } })
  assert.equal(bare?.complete, false)
})

test('the list request asks for a page of ten and keeps the upstream message', async () => {
  let body = ''
  const page = await fetchSilentPage({
    fetchImpl: async (_url, init) => {
      body = String(init?.body)
      return Response.json({
        code: 0,
        message: 'OK',
        data: { data: [{ tuid: 1, tname: 'a', msg: '' }], total: 21, total_page: 3 },
      })
    },
    roomId: '9',
    page: 2,
    pageSize: 10,
    csrf: 'csrf',
    cookieHeader: 'SESSDATA=secret; bili_jct=csrf',
  })
  assert.match(body, /pn=2/)
  assert.match(body, /ps=10/)
  assert.equal(page.totalPage, 3)
  assert.equal(page.rows[0]?.kind, 'direct')
  const scan = await fetchSilentPage({
    fetchImpl: async () => Response.json({ code: 100004, message: '不能禁言自己哦', data: {} }),
    roomId: '9',
    page: 1,
    pageSize: SCAN_PAGE_SIZE,
    csrf: 'csrf',
    cookieHeader: 'cookie',
  })
  assert.equal(scan.ok, false)
  assert.equal(scan.message, '不能禁言自己哦')
})
