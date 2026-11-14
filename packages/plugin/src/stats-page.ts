import type { GuardConfig } from './config.ts'

export interface StatsPayload {
  port: number | null
  ready: boolean
  overview: {
    roomId: number
    anchorUid: number
    executionUid: number | null
    liveKey: string
    phase: string
    effectiveBanEnabled: boolean
    autoBanEnabled: boolean
    queueDepth: number
    collector: string
    rawCount: number
    verdictCount: number
    suppressedCount: number
    sentCount: number
    quotaRemaining: number
    quotaLimit: number
    roomConflict: { extensionRoom: number; lookedUp: number } | null
  }
  config: GuardConfig
  alerts: Array<{ id: number; level: string; code: string; message: string; createdAt: number }>
  removedHighUsers: Array<{ uid: number; removedHigh: number; verdicts: number }>
  ratioUsers: Array<{ uid: number; ratio: number; messages: number; flagged: number }>
  verdicts: Array<{
    id: number
    liveKey: string
    uid: number
    verdict: string
    confidence: string
    category: string
    source: string
    reason: string
    msgIds: string
    createdAt: number
  }>
  pending: { loginUid: number; roomId: number; anchorUid: number } | null
}

export function statsHtml(): string {
  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>弹幕审核</title>
  <style>
    :root { color-scheme: light; font-family: "Segoe UI", sans-serif; }
    body { margin: 0; background: #f4f1ea; color: #1c1915; }
    main { max-width: 1080px; margin: 0 auto; padding: 24px 20px 48px; }
    h1 { font-size: 28px; margin: 0 0 8px; }
    h2 { font-size: 18px; margin: 28px 0 10px; }
    p { line-height: 1.5; }
    .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 10px; }
    .card, form, table, .banner { background: white; border: 1px solid #e4dccb; border-radius: 12px; }
    .card { padding: 12px 14px; }
    .card span { display: block; color: #6d6458; font-size: 12px; }
    .card strong { font-size: 20px; }
    form, .banner { padding: 14px; }
    label { display: block; margin: 8px 0; }
    input { font: inherit; padding: 6px 8px; width: min(280px, 100%); }
    table { width: 100%; border-collapse: collapse; overflow: hidden; }
    th, td { text-align: left; padding: 8px 10px; border-bottom: 1px solid #eee4d4; vertical-align: top; font-size: 14px; }
    button { font: inherit; background: #1c1915; color: white; border: 0; border-radius: 8px; padding: 8px 12px; cursor: pointer; }
    button.ghost { background: white; color: #1c1915; border: 1px solid #cfc3ae; }
    .row { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
    .warn { background: #fff4d8; }
    a { color: #8a4b08; }
  </style>
</head>
<body>
  <main>
    <h1>弹幕审核</h1>
    <p id="endpoint"></p>
    <section class="grid" id="overview"></section>
    <div class="banner warn" id="conflict" hidden></div>
    <div class="banner" id="pending" hidden></div>
    <div class="banner warn" id="circuit" hidden></div>
    <h2>运行时开关</h2>
    <div class="row">
      <button type="button" id="arm">武装</button>
      <button type="button" class="ghost" id="disarm">解除武装</button>
      <button type="button" id="confirm" hidden>确认切换执行账号</button>
      <button type="button" id="reset" hidden>恢复熔断</button>
    </div>
    <h2>配置</h2>
    <form id="config">
      <label>主播 UID <input name="anchor_uid" type="number" min="0" step="1" /></label>
      <label>刷屏时间窗（秒） <input name="spam_window_seconds" type="number" min="1" max="120" step="1" /></label>
      <label>刷屏条数 <input name="spam_msg_count_threshold" type="number" min="1" max="40" step="1" /></label>
      <details>
        <summary>高级项</summary>
        <label>自动禁言 <input name="auto_ban_enabled" type="checkbox" /></label>
        <label>每分钟上限 <input name="ban_rate_limit_per_min" type="number" min="1" max="60" step="1" /></label>
        <label>ban_hour（只有 0 会发送，请求里的 hour 固定为 0） <input name="ban_hour" type="number" step="1" /></label>
        <label>白名单 UID，逗号分隔 <input name="whitelist_uids" type="text" /></label>
        <label>temperature <input name="temperature" type="number" min="0" max="1" step="0.1" /></label>
      </details>
      <p><button type="submit">保存配置</button></p>
    </form>
    <h2>告警</h2>
    <div id="alerts"></div>
    <h2>高分用户：是否存在 REMOVED 且 HIGH</h2>
    <div id="removed-high"></div>
    <h2>高分用户：(REMOVED + FLAGGED) / 弹幕数</h2>
    <div id="ratio"></div>
    <h2>裁决明细</h2>
    <p><a href="/api/v1/verdicts.jsonl">导出 JSONL</a></p>
    <div id="verdicts"></div>
  </main>
  <script>
    const $ = (id) => document.getElementById(id)
    function card(label, value) {
      const node = document.createElement('div')
      node.className = 'card'
      const span = document.createElement('span')
      span.textContent = label
      const strong = document.createElement('strong')
      strong.textContent = value
      node.append(span, strong)
      return node
    }
    function table(headers, rows) {
      const wrap = document.createElement('table')
      const head = document.createElement('tr')
      for (const header of headers) {
        const cell = document.createElement('th')
        cell.textContent = header
        head.append(cell)
      }
      wrap.append(head)
      for (const row of rows) {
        const tr = document.createElement('tr')
        for (const value of row) {
          const cell = document.createElement('td')
          cell.textContent = value
          tr.append(cell)
        }
        wrap.append(tr)
      }
      return wrap
    }
    function fill(form, config) {
      for (const key of ['anchor_uid', 'spam_window_seconds', 'spam_msg_count_threshold', 'ban_rate_limit_per_min', 'ban_hour', 'temperature']) {
        form.elements[key].value = String(config[key])
      }
      form.elements.auto_ban_enabled.checked = config.auto_ban_enabled
      form.elements.whitelist_uids.value = config.whitelist_uids.join(',')
    }
    async function runtime(action) {
      await fetch('/api/v1/runtime', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action }) })
      await load()
    }
    async function load() {
      const payload = await (await fetch('/api/v1/stats')).json()
      const view = payload.overview
      $('endpoint').textContent = payload.port ? '统计页端口 ' + payload.port : '插件未就绪'
      const box = $('overview')
      box.replaceChildren(
        card('房间', String(view.roomId || '—')),
        card('本场', view.liveKey || '—'),
        card('阶段', view.phase),
        card('effective_ban_enabled', view.effectiveBanEnabled ? 'true' : 'false'),
        card('自动禁言', view.autoBanEnabled ? '开' : '关'),
        card('本分钟剩余', String(view.quotaRemaining) + ' / ' + String(view.quotaLimit)),
        card('队列', String(view.queueDepth)),
        card('采集', view.collector),
        card('弹幕', String(view.rawCount)),
        card('裁决', String(view.verdictCount)),
        card('干跑记录', String(view.suppressedCount)),
        card('已发出', String(view.sentCount))
      )
      $('conflict').hidden = !view.roomConflict
      if (view.roomConflict) $('conflict').textContent = '房间号冲突：扩展 ' + view.roomConflict.extensionRoom + '，按主播 UID 查到 ' + view.roomConflict.lookedUp + '。采集使用扩展值。'
      $('pending').hidden = !payload.pending
      $('confirm').hidden = !payload.pending
      if (payload.pending) $('pending').textContent = '登录 UID ' + payload.pending.loginUid + ' 与当前执行账号不同，确认后才会更换执行用的登录态。'
      $('circuit').hidden = view.phase !== 'circuitOpen'
      $('reset').hidden = view.phase !== 'circuitOpen'
      if (view.phase === 'circuitOpen') $('circuit').textContent = '熔断已打开，需要人工恢复。'
      const editing = document.activeElement && document.activeElement.form === $('config')
      if (!editing) fill($('config'), payload.config)
      const alerts = $('alerts')
      alerts.replaceChildren(payload.alerts.length ? table(['时间', '代码', '内容'], payload.alerts.map((item) => [new Date(item.createdAt).toLocaleString(), item.code, item.message])) : document.createTextNode('没有告警'))
      $('removed-high').replaceChildren(table(['UID', 'REMOVED+HIGH', '裁决数'], payload.removedHighUsers.map((item) => [String(item.uid), String(item.removedHigh), String(item.verdicts)])))
      $('ratio').replaceChildren(table(['UID', '比例', '命中', '弹幕数'], payload.ratioUsers.map((item) => [String(item.uid), Number(item.ratio).toFixed(2), String(item.flagged), String(item.messages)])))
      $('verdicts').replaceChildren(table(['UID', '裁决', '信心', '类别', '来源', '理由'], payload.verdicts.map((item) => [String(item.uid), item.verdict, item.confidence, item.category, item.source, item.reason])))
    }
    $('arm').onclick = () => runtime('arm')
    $('disarm').onclick = () => runtime('disarm')
    $('confirm').onclick = () => runtime('confirm-account')
    $('reset').onclick = () => runtime('reset-circuit')
    $('config').onsubmit = async (event) => {
      event.preventDefault()
      const form = event.currentTarget
      const whitelist = form.elements.whitelist_uids.value.split(/[,\\s]+/).filter(Boolean).map(Number)
      const body = {
        anchor_uid: Number(form.elements.anchor_uid.value),
        spam_window_seconds: Number(form.elements.spam_window_seconds.value),
        spam_msg_count_threshold: Number(form.elements.spam_msg_count_threshold.value),
        auto_ban_enabled: form.elements.auto_ban_enabled.checked,
        ban_rate_limit_per_min: Number(form.elements.ban_rate_limit_per_min.value),
        ban_hour: Number(form.elements.ban_hour.value),
        whitelist_uids: whitelist,
        temperature: Number(form.elements.temperature.value)
      }
      await fetch('/api/v1/config', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
      await load()
    }
    load()
    setInterval(load, 3000)
  </script>
</body>
</html>`
}
