export type FailureScope = 'danmu' | 'room' | 'ds'

interface FailureHint {
  reason: string
  action: string
}

const DANMU: Record<string, FailureHint> = {
  '-352': {
    reason: 'B 站风控拒绝了弹幕配置或握手，请求不像浏览器，或短时间重试太多。',
    action: '保留浏览器 User-Agent 和直播间 Referer，重新同步登录态，并把重连保持在 15 秒以上。',
  },
  '-412': {
    reason: 'B 站风控拦截了这次弹幕请求。',
    action: '先停止连续重连，重新同步登录态，过几分钟再连。',
  },
  '-101': {
    reason: '登录态无效，SESSDATA 过期或没有带上。',
    action: '在直播间页面重新登录，再点「立即同步」。',
  },
  '-111': {
    reason: 'csrf 校验失败，bili_jct 和请求里的 csrf 不一致。',
    action: '重新同步登录态，不要手改 Cookie。',
  },
  '-400': {
    reason: '弹幕接口参数错误，房间号或签名字段不对。',
    action: '确认房间号是当前直播间的号码，必要时改用短号对应的长号。',
  },
  '-403': {
    reason: '弹幕接口拒绝访问。',
    action: '确认这个账号仍是该房间的主播或房管，稍后再试。',
  },
  '-404': {
    reason: '房间或弹幕接口不存在。',
    action: '核对房间号是否仍有效。',
  },
  '-509': {
    reason: '弹幕接口请求过频。',
    action: '拉长重试间隔，避免多个客户端同时连同一房间。',
  },
  '1006': {
    reason: '套接字异常关闭，常见于风控掐断或网络中断。',
    action: '同一条日志里若还有 -352 或 -412，按风控处理；否则检查网络后再重连。',
  },
}

const ROOM: Record<string, FailureHint> = {
  '-352': DANMU['-352'],
  '-412': {
    reason: 'B 站风控拦截了直播间操作。',
    action: '停止连续禁言或拉名单，重新同步登录态后再试。',
  },
  '-101': {
    reason: '操作直播间时登录态无效。',
    action: '在直播间页面重新登录，再点「立即同步」。',
  },
  '-111': {
    reason: '操作直播间时 csrf 校验失败。',
    action: '重新同步登录态，不要手改 Cookie。',
  },
  '-400': {
    reason: '直播间接口参数错误。',
    action: '核对房间号和用户 UID 是否为正整数。',
  },
  '-403': {
    reason: '直播间接口拒绝这次操作。',
    action: '确认当前账号是该房间的房管或主播。',
  },
  '-404': {
    reason: '直播间或用户不存在。',
    action: '核对房间号和目标 UID。',
  },
  '-509': {
    reason: '直播间操作过频，被限流或风控。',
    action: '降低禁言频率，等一分钟后再试。',
  },
  '17002': {
    reason: '当前账号没有这个房间的房管权限。',
    action: '改用该房间的房管或主播账号同步。',
  },
  '100004': {
    reason: '不能禁言自己。',
    action: '不要对当前登录 UID 发禁言，这不是权限故障。',
  },
}

const DS: Record<string, FailureHint> = {
  '401': {
    reason: 'DeepSeek 或模型路由拒绝了身份，密钥无效、过期或未配置。',
    action: '在 Harness 的模型路由里重新填写 DeepSeek 密钥。',
  },
  '402': {
    reason: '模型账户余额不足。',
    action: '充值，或改用有额度的路由。',
  },
  '403': {
    reason: '密钥无权调用这个模型。',
    action: '核对 model 是否对该密钥开放。',
  },
  '404': {
    reason: '模型或补全接口不存在。',
    action: '把 model 改成该 provider 当前提供的名字。',
  },
  '422': {
    reason: '补全请求体不被接受。',
    action: '看失败文本里的字段，缩短输入或检查温度。',
  },
  '429': {
    reason: '模型请求频率或配额用尽。',
    action: '稍后重试，并降低自动审核的调用次数。',
  },
  '500': {
    reason: '模型服务暂时出错。',
    action: '稍后重试。连续出现时再看 Harness 里的路由状态。',
  },
  '502': {
    reason: '模型网关暂时不可用。',
    action: '稍后重试，不要连续立刻重发。',
  },
  '503': {
    reason: '模型服务过载或维护。',
    action: '稍后重试。',
  },
  '504': {
    reason: '模型请求超时。',
    action: '稍后重试。输入很长时先缩短这一批。',
  },
  route: {
    reason: '没有可用的模型路由或模型名。',
    action: '在 Harness 配好 DeepSeek 路由，或在插件配置里写上 provider 和 model。',
  },
}

const NETWORK: Record<string, FailureHint> = {
  ECONNRESET: {
    reason: '对端把连接重置了。',
    action: '稍后重试。若同时出现 -352，按风控处理。',
  },
  ECONNREFUSED: {
    reason: '目标端口拒绝连接。',
    action: '确认本机服务或模型路由已经启动。',
  },
  ETIMEDOUT: {
    reason: '连接超时。',
    action: '检查网络后重试，不要把重试间隔再缩短。',
  },
  ENOTFOUND: {
    reason: '域名没有解析到地址。',
    action: '检查本机 DNS 和网络。',
  },
  EAI_AGAIN: {
    reason: '域名解析暂时失败。',
    action: '稍后重试，并检查 DNS。',
  },
}

const PHRASES: Array<{ scope: FailureScope | 'any'; pattern: RegExp; code: string }> = [
  { scope: 'danmu', pattern: /风控/, code: '-352' },
  { scope: 'room', pattern: /风控/, code: '-352' },
  { scope: 'danmu', pattern: /未登录|login/i, code: '-101' },
  { scope: 'room', pattern: /未登录|login/i, code: '-101' },
  { scope: 'room', pattern: /不能禁言自己/, code: '100004' },
  { scope: 'room', pattern: /权限|房管/, code: '17002' },
  { scope: 'ds', pattern: /model route unavailable|模型不可用|没有可用路由/, code: 'route' },
  { scope: 'ds', pattern: /insufficient balance|余额不足|quota exceeded/i, code: '402' },
  { scope: 'ds', pattern: /rate limit|too many requests/i, code: '429' },
  { scope: 'ds', pattern: /invalid api key|unauthorized|authentication/i, code: '401' },
]

function table(scope: FailureScope): Record<string, FailureHint> {
  if (scope === 'danmu') return DANMU
  if (scope === 'room') return ROOM
  return DS
}

function pushCode(found: string[], code: string): void {
  if (!found.includes(code)) found.push(code)
}

export function failureCodes(scope: FailureScope, source: string): string[] {
  const found: string[] = []
  const bili = source.match(/-101|-111|-352|-400|-403|-404|-412|-509|\b17002\b|\b1006\b/g) ?? []
  for (const code of bili) {
    if (table(scope)[code]) pushCode(found, code)
  }
  if (scope !== 'ds') {
    const http = source.match(/\bhttp=(\d{3})\b/g) ?? []
    for (const item of http) {
      const code = `-${item.slice(5)}`
      if (table(scope)[code]) pushCode(found, code)
    }
  }
  if (scope === 'ds') {
    const qualified = source.match(
      /(?:status(?:\s*code)?|http|code)\s*[=: ]\s*(401|402|403|404|422|429|500|502|503|504)\b/gi,
    )
    for (const item of qualified ?? []) {
      const code = item.match(/401|402|403|404|422|429|500|502|503|504/)?.[0]
      if (code) pushCode(found, code)
    }
    const bare = source.match(/\b(401|402|422|429)\b/g) ?? []
    for (const code of bare) pushCode(found, code)
  }
  const errno = source.match(/\b(ECONNRESET|ECONNREFUSED|ETIMEDOUT|ENOTFOUND|EAI_AGAIN)\b/g) ?? []
  for (const code of errno) pushCode(found, code)
  if (found.length === 0) {
    for (const phrase of PHRASES) {
      if (phrase.scope !== 'any' && phrase.scope !== scope) continue
      if (phrase.pattern.test(source)) pushCode(found, phrase.code)
    }
  }
  return found.slice(0, 3)
}

export function explainFailure(scope: FailureScope, source: string): string {
  const hints = failureCodes(scope, source).flatMap((code) => {
    const hint = table(scope)[code] ?? NETWORK[code]
    if (!hint) return []
    return [`〔${code}〕原因：${hint.reason} 处理：${hint.action}`]
  })
  return hints.join(' ')
}

export function attachHint(scope: FailureScope, line: string): string {
  if (line.includes('原因：')) return line
  const hint = explainFailure(scope, line)
  return hint === '' ? line : `${line} ${hint}`
}
