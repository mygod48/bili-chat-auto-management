import assert from 'node:assert/strict'
import test from 'node:test'
import { acceptMerged, acceptPolicy, ADAPT_SYSTEM, adaptPrompt, draftPrompt, effectivePolicy, insertPolicyLine, keepsSectionText, OPERATE_SYSTEM, operatePrompt } from '../src/analysis/policy-text.ts'
import { renamePolicyLevels } from '../src/analysis/prompt.ts'

test('old policy headings become BANNED and IGNORE', () => {
  const named = renamePolicyLevels('REMOVED：骂人\n不要判成 REMOVED：玩笑')
  assert.equal(named, 'BANNED：骂人\nIGNORE：玩笑')
  assert.match(effectivePolicy(''), /^BANNED：/)
  assert.match(effectivePolicy(''), /IGNORE：/)
})

test('a new sentence lands in the requested section once', () => {
  const banned = insertPolicyLine('', 'BANNED', '嘲讽体重记为高风险')
  assert.match(banned, /BANNED：.*嘲讽体重记为高风险/)
  assert.equal(insertPolicyLine(banned, 'BANNED', '嘲讽体重记为高风险'), banned)
  const ignored = insertPolicyLine(banned, 'IGNORE', '反问杠铃重量不要禁言')
  assert.match(ignored, /IGNORE：.*反问杠铃重量不要禁言/)
  assert.doesNotMatch(ignored, /BANNED：.*反问杠铃重量/)
})

test('an edit prompt keeps the streamer background beside the instruction', () => {
  const prompt = operatePrompt('BANNED：骂人\nFLAGGED：广告\nIGNORE：玩笑', '体重嘲讽也禁言', '健身主播')
  assert.match(prompt, /健身主播/)
  assert.match(prompt, /不要单独因为这段去增删规则/)
  assert.match(prompt, /体重嘲讽也禁言/)
  assert.equal(operatePrompt('BANNED：骂人', '加一条').includes('主播基本情况'), false)
})

test('a profile edit uses the streamer background as the change itself', () => {
  const prompt = adaptPrompt('BANNED：骂人\nFLAGGED：广告\nIGNORE：玩笑', '健身主播，训练口号不要禁')
  assert.match(prompt, /健身主播，训练口号不要禁/)
  assert.match(prompt, /按主播基本情况调整上面的策略/)
  assert.match(prompt, /BANNED：骂人/)
})

test('a profile edit copies how viewers address the streamer when that is written', () => {
  const prompt = adaptPrompt('BANNED：骂人\nFLAGGED：广告\nIGNORE：玩笑', '观众常叫她老鼠')
  assert.match(prompt, /常用称呼/)
  assert.match(prompt, /人称指向/)
  assert.match(prompt, /称呼：/)
  assert.match(prompt, /不要编造称呼/)
  assert.match(ADAPT_SYSTEM, /称呼：/)
  assert.match(ADAPT_SYSTEM, /不要编造称呼/)
  assert.equal(OPERATE_SYSTEM.includes('称呼：'), false)
})

test('a dialog instruction edit can carry the same address note', () => {
  const prompt = operatePrompt('BANNED：骂人\nFLAGGED：广告\nIGNORE：玩笑', '体重嘲讽也禁言', '观众常叫她老鼠', true)
  assert.match(prompt, /称呼：/)
  assert.match(prompt, /不要编造称呼/)
  assert.equal(operatePrompt('BANNED：骂人', '加一条', '观众常叫她老鼠').includes('称呼：'), false)
  assert.equal(operatePrompt('BANNED：骂人', '加一条', '   ', true).includes('称呼：'), false)
})

test('one draft prompt can carry several danmaku', () => {
  assert.match(draftPrompt('IGNORE', '一条'), /弹幕：一条/)
  const many = draftPrompt('BANNED', '甲\n乙')
  assert.match(many, /甲/)
  assert.match(many, /乙/)
  assert.match(many, /写一条规则/)
})

test('merged policy must keep both headings', () => {
  assert.equal(acceptMerged('说明\nBANNED：骂人\nFLAGGED：广告\nIGNORE：玩笑'), 'BANNED：骂人\nFLAGGED：广告\nIGNORE：玩笑')
  assert.equal(acceptMerged('只有一句'), null)
  assert.equal(acceptPolicy('BANNED：骂人\nFLAGGED：广告\nIGNORE：玩笑'), 'BANNED：骂人\nFLAGGED：广告\nIGNORE：玩笑')
  assert.equal(acceptPolicy('BANNED：骂人\nIGNORE：玩笑'), null)
  const before = 'BANNED：嘲讽体重\nFLAGGED：广告\nIGNORE：玩笑'
  assert.equal(keepsSectionText(before, 'BANNED：把嘲讽体重视为高风险。\nFLAGGED：广告。\nIGNORE：玩笑。'), true)
  assert.equal(keepsSectionText(before, 'BANNED：\nFLAGGED：广告\nIGNORE：玩笑'), false)
})
