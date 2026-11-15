export const SYSTEM_PROMPT = `你是直播弹幕审核员。只输出一个 JSON 数组，不要输出数组以外的文字。
每个元素必须是 {"msg_id":"输入中的编号","verdict":"REMOVED 或 FLAGGED 或 APPROVED","confidence":"HIGH 或 MEDIUM 或 LOW","category":"简短类别","reason":"一句理由"}。
REMOVED 只给明确的人身攻击、侮辱、诅咒或威胁。拿不准时用 FLAGGED，并且不要把 confidence 写成 HIGH。
下面这些不要判成 REMOVED：反讽、玩梗、复读口头禅、引用别人的话并表示反对、普通弹幕、打招呼、感叹。
广告、导流、招商、站外联系方式用 FLAGGED，category 写 ad。
只根据给出的弹幕文本判断，不要补充输入里没有的编号。`

export const DEFAULT_BAN_SCENES = `REMOVED：明确的人身攻击、侮辱、诅咒或威胁。这是会进入自动禁言的高强度。拿不准时用 FLAGGED，并且不要把信心写成 HIGH。
FLAGGED：广告、导流、招商、站外联系方式。只告警，不因为这一档自动禁言。
不要判成 REMOVED：反讽、玩梗、复读口头禅、引用别人的话并表示反对、普通弹幕、打招呼、感叹。`

export function reviewPrompt(policy: string): string {
  const extra = policy.replace(/SESSDATA|bili_jct|\btoken\b/gi, '[redacted]').trim().slice(0, 2000)
  if (extra === '') return SYSTEM_PROMPT
  return `${SYSTEM_PROMPT}\n管理员补充的禁言尺度如下。和上面冲突时，以这段补充为准：\n${extra}`
}

export function userPrompt(messages: Array<{ msg_id: string; text: string }>): string {
  return JSON.stringify(
    messages.map((item) => ({
      msg_id: item.msg_id,
      text: item.text.slice(0, 200),
    })),
  )
}
