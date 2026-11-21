export const SYSTEM_PROMPT = `你是直播弹幕审核员。只输出一个 JSON 数组，不要输出数组以外的文字。
每个元素必须是 {"msg_id":"输入中的编号","verdict":"BANNED 或 FLAGGED 或 APPROVED","confidence":"HIGH 或 MEDIUM 或 LOW","category":"简短类别","reason":"一句理由"}。
BANNED 只给明确的人身攻击、侮辱、诅咒或威胁。这是高风险，会进入自动禁言。拿不准时用 FLAGGED，并且不要把 confidence 写成 HIGH。
IGNORE 这一档用 APPROVED：反讽、玩梗、复读口头禅、引用别人的话并表示反对、普通弹幕、打招呼、感叹。
广告、导流、招商、站外联系方式用 FLAGGED，category 写 ad。
只根据给出的弹幕文本判断，不要补充输入里没有的编号。`

export const DEFAULT_BAN_SCENES = `BANNED：明确的人身攻击、侮辱、诅咒或威胁。这是高风险，会进入自动禁言。拿不准时用 FLAGGED，并且不要把信心写成 HIGH。
FLAGGED：广告、导流、招商、站外联系方式。只告警，不因为这一档自动禁言。
IGNORE：反讽、玩梗、复读口头禅、引用别人的话并表示反对、普通弹幕、打招呼、感叹。`

export const POLICY_LIMIT = 8000

export function renamePolicyLevels(text: string): string {
  return text.replaceAll('不要判成 REMOVED', 'IGNORE').replaceAll('REMOVED', 'BANNED')
}

export const LIVE_SYSTEM_PROMPT = `你是直播弹幕审核员。只输出一个 JSON 数组，不要输出数组以外的文字。
只放入需要告警或禁言的弹幕。通过的弹幕不要出现在数组里。没有需要告警或禁言时，输出 []。
每个元素必须是 {"msg_id":"输入中的短编号","verdict":"BANNED 或 FLAGGED","confidence":"HIGH 或 MEDIUM 或 LOW","category":"简短类别","reason":"一句理由"}。
编号只用输入里的 1、2、3 这种短编号。
BANNED 只给明确的人身攻击、侮辱、诅咒或威胁。这是高风险，会进入自动禁言。拿不准时用 FLAGGED，并且不要把 confidence 写成 HIGH。
这些情况不要输出：反讽、玩梗、复读口头禅、引用别人的话并表示反对、普通弹幕、打招呼、感叹。
广告、导流、招商、站外联系方式用 FLAGGED，category 写 ad。
不要补充输入里没有的编号。`

function promptWithPolicy(base: string, policy: string): string {
  const extra = renamePolicyLevels(policy.replace(/SESSDATA|bili_jct|\btoken\b/gi, '[redacted]')).trim().slice(0, POLICY_LIMIT)
  if (extra === '') return base
  return `${base}\n管理员补充的禁言尺度如下。和上面冲突时，以这段补充为准：\n${extra}`
}

export function reviewPrompt(policy: string): string {
  return promptWithPolicy(SYSTEM_PROMPT, policy)
}

export function liveReviewPrompt(policy: string): string {
  return promptWithPolicy(LIVE_SYSTEM_PROMPT, policy)
}

export const SPAM_REVIEW_PROMPT = `你在复核同一个人是否在刷屏。输入按时间从早到晚排列，前面是更早的发言，后面是刚凑满刷屏时间窗的发言。
只输出一个 JSON 对象，不要输出别的文字：{"verdict":"BANNED 或 FLAGGED 或 APPROVED","confidence":"HIGH 或 MEDIUM 或 LOW","category":"简短类别","reason":"一句审核意见"}。
只有明确的刷屏骚扰、人身攻击、侮辱、诅咒或威胁才用 BANNED，并且 confidence 写 HIGH。
复读口号、加油、打招呼、抽奖口令用 APPROVED。拿不准用 FLAGGED，不要把 confidence 写成 HIGH。`

export function parseSpamReview(raw: string): { pass: boolean; opinion: string; confidence: 'HIGH' | 'MEDIUM' | 'LOW' } {
  const failed = { pass: false, opinion: 'AI没有给出可用结论', confidence: 'LOW' as const }
  const start = raw.indexOf('{')
  const end = raw.lastIndexOf('}')
  if (start < 0 || end <= start) return failed
  let record: Record<string, unknown>
  try {
    const parsed = JSON.parse(raw.slice(start, end + 1)) as unknown
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return failed
    record = parsed as Record<string, unknown>
  } catch {
    return failed
  }
  const verdict = record.verdict === 'REMOVED' ? 'BANNED' : record.verdict
  const confidence = record.confidence === 'HIGH' || record.confidence === 'MEDIUM' || record.confidence === 'LOW' ? record.confidence : 'LOW'
  const reason = typeof record.reason === 'string' ? record.reason.replace(/\s+/g, ' ').trim().slice(0, 200) : ''
  const category = typeof record.category === 'string' ? record.category.trim() : ''
  if (reason === '' || category === '') {
    return { pass: false, opinion: reason || failed.opinion, confidence: confidence === 'HIGH' ? 'MEDIUM' : confidence }
  }
  const pass = verdict === 'BANNED' && confidence === 'HIGH'
  return { pass, opinion: reason, confidence: pass ? 'HIGH' : confidence === 'HIGH' ? 'MEDIUM' : confidence }
}

export function userPrompt(messages: Array<{ msg_id: string; text: string }>): string {
  return JSON.stringify(
    messages.map((item) => ({
      msg_id: item.msg_id,
      text: item.text.slice(0, 200),
    })),
  )
}
