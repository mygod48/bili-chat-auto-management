import assert from 'node:assert/strict'
import test from 'node:test'
import { classifyBatch, createFilterState, fixedDanmuLines, isFixedDanmu, isInterjection, isNoise, isVoteBallot, shouldFlush, spamCheckEnabled } from '../src/collector/filter.ts'
import { backoffMs, shouldReconnect, SILENCE_MS } from '../src/collector/collector.ts'

test('spam counts across flushes and does not reset when a batch fills up', () => {
  const state = createFilterState()
  const context = {
    nowMs: 0,
    anchorUid: '9',
    loginUid: '7',
    whitelist: [],
    windowSeconds: 10,
    threshold: 5,
  }
  const first = [0, 1, 2].map((ts) => ({
    msg_id: `a${ts}`,
    uid: '42',
    uname: 'u',
    text: `hello ${ts}`,
    ts,
    isAdmin: false,
    isGuard: false,
    emoticonOnly: false,
  }))
  const early = classifyBatch(state, first, context)
  assert.equal(early.every((row) => row.spam === false), true)
  const second = [3, 4].map((ts) => ({
    msg_id: `b${ts}`,
    uid: '42',
    uname: 'u',
    text: `hello ${ts}`,
    ts,
    isAdmin: false,
    isGuard: false,
    emoticonOnly: false,
  }))
  const later = classifyBatch(state, second, context)
  assert.equal(later[0]?.spam, false)
  assert.equal(later[1]?.spam, true)
  assert.equal(later[1]?.verdict, null)
  assert.equal(later[1]?.sendToModel, false)
  assert.deepEqual(later[1]?.reviewTexts?.map((item) => item.msg_id), ['a0', 'a1', 'a2', 'b3', 'b4'])
  assert.equal(state.hits.get('42')?.length, 5)
  assert.equal(shouldFlush(50, 0), true)
  assert.equal(shouldFlush(40, 0), false)
  assert.equal(shouldFlush(10, 10_000), true)
  assert.equal(shouldFlush(10, 9_999), false)
  assert.equal(shouldFlush(9, 60_000), false)
  assert.equal(shouldFlush(3, 1999), false)
  assert.equal(state.hits.get('42')?.length, 5)
  const expired = classifyBatch(state, [{
    msg_id: 'late',
    uid: '42',
    uname: 'u',
    text: 'hello later',
    ts: 20,
    isAdmin: false,
    isGuard: false,
    emoticonOnly: false,
  }], context)
  assert.equal(expired[0]?.spam, false)
})

test('spam detection stays off while the streamer is offline and does not keep a count', () => {
  assert.equal(spamCheckEnabled(true, 'off'), false)
  assert.equal(spamCheckEnabled(true, 'on'), true)
  assert.equal(spamCheckEnabled(true, 'unknown'), true)
  assert.equal(spamCheckEnabled(false, 'off'), true)
  const state = createFilterState()
  const context = {
    nowMs: 0,
    anchorUid: '9',
    loginUid: '7',
    whitelist: [],
    windowSeconds: 10,
    threshold: 2,
    detectSpam: false,
  }
  const rows = classifyBatch(state, [0, 1].map((ts) => ({
    msg_id: `off${ts}`,
    uid: '42',
    uname: 'u',
    text: `hello ${ts}`,
    ts,
    isAdmin: false,
    isGuard: false,
    emoticonOnly: false,
  })), context)
  assert.equal(rows.every((row) => row.spam === false && row.sendToModel === true), true)
  assert.equal(state.hits.get('42'), undefined)
})

test('fixed lottery lines drop blanks, short rows, and invisible characters', () => {
  const lines = fixedDanmuLines(' \n老板大气！点点红包抽礼物！\n\n短\n\u200b  老板大气，抽到红包就上舰！  \n1234\n12345\n')
  assert.deepEqual(lines, ['老板大气！点点红包抽礼物！', '老板大气，抽到红包就上舰！', '12345'])
  assert.equal(isFixedDanmu('  老板大气！点点红包抽礼物！\u200b', lines), true)
  assert.equal(isFixedDanmu('你好呀今天', lines), false)
})

test('lottery text stays out of spam and out of the model, and a burst includes earlier lines', () => {
  const state = createFilterState()
  const context = {
    nowMs: 0,
    anchorUid: '9',
    loginUid: '7',
    whitelist: [],
    windowSeconds: 10,
    threshold: 2,
    fixedTexts: fixedDanmuLines('老板大气！点点红包抽礼物！'),
  }
  const fixed = classifyBatch(state, [0, 1].map((ts) => ({
    msg_id: `red${ts}`,
    uid: '42',
    uname: 'u',
    text: '老板大气！点点红包抽礼物！',
    ts,
    isAdmin: false,
    isGuard: false,
    emoticonOnly: false,
  })), context)
  assert.equal(fixed.every((row) => row.source === 'fixed' && row.sendToModel === false && row.spam === false), true)
  const prior = classifyBatch(state, [{
    msg_id: 'earlier',
    uid: '42',
    uname: 'u',
    text: '之前说过的一句话呀',
    ts: 0,
    isAdmin: false,
    isGuard: false,
    emoticonOnly: false,
  }], context)
  assert.equal(prior[0]?.sendToModel, true)
  const burst = classifyBatch(state, [20, 21].map((ts) => ({
    msg_id: `burst${ts}`,
    uid: '42',
    uname: 'u',
    text: `窗里${ts}`,
    ts,
    isAdmin: false,
    isGuard: false,
    emoticonOnly: false,
  })), context)
  assert.equal(burst[1]?.spam, true)
  assert.deepEqual(burst[1]?.reviewTexts?.map((item) => item.msg_id), ['earlier', 'burst20', 'burst21'])
})

test('repeated interjections stay local and ordinary short lines still go to the model', () => {
  assert.equal(isInterjection('哈哈哈哈哈哈哈'), true)
  assert.equal(isInterjection('哈'), true)
  assert.equal(isInterjection('啊啊啊'), true)
  assert.equal(isInterjection('哈哈哈！！'), true)
  assert.equal(isInterjection('hhhh'), true)
  assert.equal(isInterjection('emmm'), true)
  assert.equal(isInterjection('确实'), false)
  assert.equal(isInterjection('哈哈你这个废物'), false)
  assert.equal(isVoteBallot('同意'), true)
  assert.equal(isVoteBallot('不同意'), true)
  assert.equal(isVoteBallot('同意！'), true)
  assert.equal(isVoteBallot(' 不同意 '), true)
  assert.equal(isVoteBallot('我同意'), false)
  assert.equal(isVoteBallot('不同意这个'), false)
  const state = createFilterState()
  const context = {
    nowMs: 0,
    anchorUid: '9',
    loginUid: '7',
    whitelist: [],
    windowSeconds: 10,
    threshold: 5,
  }
  const rows = classifyBatch(state, [
    {
      msg_id: 'laugh',
      uid: '42',
      uname: 'u',
      text: '哈哈哈哈哈哈哈',
      ts: 1,
      isAdmin: false,
      isGuard: false,
      emoticonOnly: false,
    },
    {
      msg_id: 'talk',
      uid: '43',
      uname: 'u',
      text: '确实',
      ts: 2,
      isAdmin: false,
      isGuard: false,
      emoticonOnly: false,
    },
  ], context)
  assert.equal(rows[0]?.sendToModel, false)
  assert.equal(rows[0]?.verdict, 'APPROVED')
  assert.equal(rows[0]?.spam, false)
  assert.equal(rows[1]?.sendToModel, true)
  const burst = classifyBatch(state, [2, 3, 4, 5].map((ts) => ({
    msg_id: `laugh${ts}`,
    uid: '42',
    uname: 'u',
    text: '哈哈',
    ts,
    isAdmin: false,
    isGuard: false,
    emoticonOnly: false,
  })), context)
  assert.equal(burst.at(-1)?.spam, true)
  assert.equal(burst.at(-1)?.sendToModel, false)
})

test('danmaku without letters or han stays local, including digits mixed with symbols', () => {
  assert.equal(isNoise('666', false), true)
  assert.equal(isNoise('666!!!', false), true)
  assert.equal(isNoise('1 2 3', false), true)
  assert.equal(isNoise('[笑哭]666', false), true)
  assert.equal(isNoise('￥100', false), true)
  assert.equal(isNoise('１２３', false), true)
  assert.equal(isNoise('①②③', false), true)
  assert.equal(isNoise('666元', false), false)
  assert.equal(isNoise('100块', false), false)
  assert.equal(isNoise('[笑哭]你好', false), false)
  const state = createFilterState()
  const context = {
    nowMs: 0,
    anchorUid: '9',
    loginUid: '7',
    whitelist: [],
    windowSeconds: 10,
    threshold: 2,
  }
  const rows = classifyBatch(state, [
    { msg_id: 'digits', uid: '42', uname: 'u', text: '666!!!', ts: 1, isAdmin: false, isGuard: false, emoticonOnly: false },
    { msg_id: 'again', uid: '42', uname: 'u', text: '￥100', ts: 2, isAdmin: false, isGuard: false, emoticonOnly: false },
    { msg_id: 'words', uid: '43', uname: 'u', text: '100块', ts: 3, isAdmin: false, isGuard: false, emoticonOnly: false },
  ], context)
  assert.equal(rows[0]?.sendToModel, false)
  assert.equal(rows[0]?.reason, '没有字母或汉字')
  assert.equal(rows[0]?.spam, false)
  assert.equal(rows[1]?.sendToModel, false)
  assert.equal(rows[1]?.spam, true)
  assert.equal(rows[1]?.reason, '刷屏')
  assert.deepEqual(rows[1]?.reviewTexts?.map((item) => item.text), ['666!!!', '￥100'])
  assert.equal(rows[2]?.sendToModel, true)
})

test('vote ballots stay out of the content model and still trip spam', () => {
  const state = createFilterState()
  const context = {
    nowMs: 0,
    anchorUid: '9',
    loginUid: '7',
    whitelist: [],
    windowSeconds: 10,
    threshold: 2,
  }
  const rows = classifyBatch(state, [
    { msg_id: 'yes', uid: '42', uname: 'u', text: '同意', ts: 1, isAdmin: false, isGuard: false, emoticonOnly: false },
    { msg_id: 'no', uid: '42', uname: 'u', text: '不同意！', ts: 2, isAdmin: false, isGuard: false, emoticonOnly: false },
    { msg_id: 'talk', uid: '43', uname: 'u', text: '我同意', ts: 3, isAdmin: false, isGuard: false, emoticonOnly: false },
  ], context)
  assert.equal(rows[0]?.sendToModel, false)
  assert.equal(rows[0]?.reason, '投票口令')
  assert.equal(rows[1]?.sendToModel, false)
  assert.equal(rows[1]?.spam, true)
  assert.equal(rows[1]?.reason, '刷屏')
  assert.equal(rows[2]?.sendToModel, true)
})

test('reconnect backoff grows from one second and silence uses either clock', () => {
  assert.equal(backoffMs(0, 0), 1000)
  assert.equal(backoffMs(1, 0), 2000)
  assert.equal(backoffMs(2, 0), 4000)
  assert.equal(backoffMs(6, 0), 60_000)
  assert.equal(backoffMs(0, 1), 1251)
  assert.equal(shouldReconnect(SILENCE_MS, 0, SILENCE_MS), true)
  assert.equal(shouldReconnect(SILENCE_MS, SILENCE_MS, 0), false)
  assert.equal(shouldReconnect(SILENCE_MS - 1, 0, 0), false)
})
