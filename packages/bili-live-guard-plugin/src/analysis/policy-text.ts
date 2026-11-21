import { DEFAULT_BAN_SCENES, POLICY_LIMIT, renamePolicyLevels } from './prompt.ts'

export type PolicySection = 'BANNED' | 'IGNORE'

const DRAFT_SYSTEM = `你在为直播弹幕审核写一条短规则。只输出这一句规则，不要加标题，不要解释，不要复述弹幕原文。`

const MERGE_SYSTEM = `你在整理直播弹幕禁言策略。只输出整理后的完整策略，不要解释。
策略必须包含这三行标题，顺序固定：BANNED：、FLAGGED：、IGNORE：。
BANNED 是高风险，类似内容应禁言。FLAGGED 只告警。IGNORE 是明确不要禁言的情况。
合并时去掉重复，保留原来已经成立的规则。`

export function effectivePolicy(stored: string): string {
  const named = renamePolicyLevels(stored).trim()
  return named === '' ? DEFAULT_BAN_SCENES : named.slice(0, POLICY_LIMIT)
}

export function draftPrompt(section: PolicySection, text: string): string {
  const aim = section === 'BANNED' ? 'BANNED（高风险，类似弹幕应禁言）' : 'IGNORE（类似弹幕不要禁言）'
  const lines = text
    .split('\n')
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter((line) => line !== '')
    .slice(0, 40)
  if (lines.length <= 1) return `目标层级：${aim}\n弹幕：${(lines[0] ?? '').slice(0, 200)}`
  const body = lines.map((line) => line.slice(0, 200)).join('\n')
  return `目标层级：${aim}\n根据下面这些弹幕写一条规则。\n弹幕：\n${body}`
}

export function mergePrompt(current: string, section: PolicySection, line: string): string {
  const aim = section === 'BANNED' ? 'BANNED（高风险）' : 'IGNORE'
  return `当前策略：\n${effectivePolicy(current)}\n\n把下面这句合并进${aim}段，然后重新整理三段：\n${line.slice(0, 400)}`
}

export function acceptMerged(raw: string): string | null {
  const start = raw.indexOf('BANNED')
  if (start < 0 || !raw.includes('IGNORE')) return null
  const text = raw.slice(start).trim()
  if (!/^BANNED\s*[：:]/m.test(text) || !/^IGNORE\s*[：:]/m.test(text)) return null
  return text.slice(0, POLICY_LIMIT)
}

const OPERATE_SYSTEM = `你在按说明修改直播弹幕禁言策略。只输出修改后的完整策略，不要解释。
策略必须包含这三行标题，顺序固定：BANNED：、FLAGGED：、IGNORE：。
BANNED 是高风险，类似内容应禁言。FLAGGED 只告警。IGNORE 是明确不要禁言的情况。
只落实说明里写明的增删改。没有提到的规则保持原样，不要改含义，不要新增说明里没有的规则。`

const ADDRESS_NOTE = `如果主播基本情况里写了观众对主播的常用称呼、昵称或人称指向，在三段标题之后另起一行，以「称呼：」开头，只写这段描述，用来判断弹幕里的代词和称呼指向主播还是别人。没有这类描述时不要写「称呼：」，不要编造称呼。`

const ADAPT_SYSTEM = `你在按主播的实际情况调整直播弹幕禁言策略。只输出修改后的完整策略，不要解释。
策略必须包含这三行标题，顺序固定：BANNED：、FLAGGED：、IGNORE：。
BANNED 是高风险，类似内容应禁言。FLAGGED 只告警。IGNORE 是明确不要禁言的情况。
根据主播基本情况调整尺度的松紧，以及这个直播间里常见内容该归到哪一段。没有被基本情况牵动的规则保持原样，不要新增基本情况里看不出来的规则。
${ADDRESS_NOTE}`

const TIDY_SYSTEM = `你在整理直播弹幕禁言策略的文字和语序，方便后续模型顺畅地对照规则检查弹幕。只输出整理后的完整策略，不要解释。
策略必须包含这三行标题，顺序固定：BANNED：、FLAGGED：、IGNORE：。
只调整措辞、标点和语序，让每条规则更清楚。禁止增删规则，禁止改变任何一条的含义、适用范围、归属层级和判定结果。`

export function operatePrompt(current: string, instruction: string, profile = '', withAddresses = false): string {
  const background = profile.replace(/SESSDATA|bili_jct|\btoken\b/gi, '[redacted]').trim().slice(0, 2000)
  const addresses = withAddresses && background !== ''
  const head = background === ''
    ? ''
    : addresses
      ? `主播基本情况，只用来理解这次修改的方向。除了末尾要求的「称呼：」行，不要单独因为这段去增删规则：\n${background}\n\n`
      : `主播基本情况，只用来理解这次修改的方向，不要单独因为这段去增删规则：\n${background}\n\n`
  const address = addresses ? `\n${ADDRESS_NOTE}` : ''
  return `${head}当前策略：\n${effectivePolicy(current)}\n\n按下面的说明修改，没有提到的内容保持原意：\n${instruction.slice(0, 2000)}${address}`
}

export function adaptPrompt(current: string, profile: string): string {
  const background = profile.replace(/SESSDATA|bili_jct|\btoken\b/gi, '[redacted]').trim().slice(0, 2000)
  return `主播基本情况：\n${background}\n\n当前策略：\n${effectivePolicy(current)}\n\n按主播基本情况调整上面的策略。没有被基本情况牵动的内容保持原意。\n${ADDRESS_NOTE}`
}

export function tidyPrompt(current: string): string {
  return `只整理下面策略的措辞和语序，不要改变含义：\n${effectivePolicy(current)}`
}

export function acceptPolicy(raw: string): string | null {
  const accepted = acceptMerged(raw)
  if (!accepted || !/^FLAGGED\s*[：:]/m.test(accepted)) return null
  return accepted
}

export function keepsSectionText(before: string, after: string): boolean {
  const left = splitSections(before)
  const right = splitSections(after)
  for (const key of ['BANNED', 'FLAGGED', 'IGNORE'] as const) {
    if (left[key].trim() !== '' && right[key].trim() === '') return false
  }
  return true
}

export { ADAPT_SYSTEM, ADDRESS_NOTE, DRAFT_SYSTEM, MERGE_SYSTEM, OPERATE_SYSTEM, TIDY_SYSTEM }

export function clipDraft(raw: string): string {
  const line = raw.replace(/SESSDATA|bili_jct|\btoken\b/gi, '').replace(/\s+/g, ' ').trim()
  return line.slice(0, 400)
}

export function insertPolicyLine(stored: string, section: PolicySection, line: string): string {
  const sentence = line.replace(/\s+/g, ' ').trim().slice(0, 400)
  const base = effectivePolicy(stored)
  if (sentence === '' || base.includes(sentence)) return base
  const blocks = splitSections(base)
  blocks[section] = `${blocks[section]} ${sentence}`.trim()
  return formatSections(blocks).slice(0, POLICY_LIMIT)
}

function splitSections(policy: string): Record<'BANNED' | 'FLAGGED' | 'IGNORE', string> {
  const blocks = { BANNED: '', FLAGGED: '', IGNORE: '' }
  let current: keyof typeof blocks | null = null
  for (const rawLine of policy.split('\n')) {
    const line = rawLine.trim()
    const head = heading(line)
    if (head) {
      current = head.key
      blocks[head.key] = joinSection(blocks[head.key], head.rest)
      continue
    }
    if (current) blocks[current] = joinSection(blocks[current], line)
  }
  if (blocks.BANNED === '' && blocks.FLAGGED === '' && blocks.IGNORE === '') blocks.BANNED = policy.trim()
  return blocks
}

function heading(line: string): { key: 'BANNED' | 'FLAGGED' | 'IGNORE'; rest: string } | null {
  const matched = /^(BANNED|高风险|FLAGGED|IGNORE)\s*[：:]\s*(.*)$/.exec(line)
  if (!matched) return null
  const key = matched[1] === '高风险' ? 'BANNED' : (matched[1] as 'BANNED' | 'FLAGGED' | 'IGNORE')
  return { key, rest: matched[2] ?? '' }
}

function joinSection(current: string, extra: string): string {
  if (extra === '') return current
  return current === '' ? extra : `${current} ${extra}`
}

function formatSections(blocks: Record<'BANNED' | 'FLAGGED' | 'IGNORE', string>): string {
  return `BANNED：${blocks.BANNED}\nFLAGGED：${blocks.FLAGGED}\nIGNORE：${blocks.IGNORE}`
}
