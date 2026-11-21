/**
 * Browser half of bili-live-guard-plugin.
 *
 * The Plugins page does not draw a Config schema by itself. It renders
 * plugins.bundle.config (keyed by package name) between the description and
 * the rows, and plugins.row.config (keyed by "<package>#<row id>") on the
 * row page. Volatile fields are what the Host settings service exposes for
 * entry id bili-live-guard; this file is the page that edits them.
 */
;(function () {
  const loader = typeof window !== 'undefined' ? window.__ModuleLoader__ : undefined
  if (!loader || typeof loader.load !== 'function') return

  const PACKAGE_NAME = 'bili-live-guard-plugin'
  const ENTRY_ID = 'bili-live-guard'
  const ROW_KEY = PACKAGE_NAME + '#' + ENTRY_ID
  const DEFAULT_BAN_SCENES = 'BANNED：明确的人身攻击、侮辱、诅咒或威胁。这是高风险，会进入自动禁言。拿不准时用 FLAGGED，并且不要把信心写成 HIGH。\nFLAGGED：广告、导流、招商、站外联系方式。只告警，不因为这一档自动禁言。\nIGNORE：反讽、玩梗、复读口头禅、引用别人的话并表示反对、普通弹幕、打招呼、感叹。'
  const DEFAULT_FIXED_DANMU = '老板大气！点点红包抽礼物！\n老板大气！点点红包抽礼物\n老板大气，抽到红包就上舰！\n老板大气，抽到红包就上舰'

  loader.load({
    id: PACKAGE_NAME,
    factory: function (require) {
      const React = require('react')
      const h = React.createElement

      const TOP_FIELDS = [
        { key: 'open_stats', label: '打开统计页', kind: 'link', fallback: 'http://127.0.0.1:7001/' },
        { key: 'anchor_uid', label: '主播 UID', kind: 'id', fallback: '' },
        { key: 'spam_window_seconds', label: '刷屏时间窗（秒）', kind: 'int', min: 1, max: 120, fallback: 10 },
        { key: 'spam_msg_count_threshold', label: '刷屏条数', kind: 'int', min: 1, max: 40, fallback: 5 },
        {
          key: 'spam_only_when_live',
          label: '只在主播开播时检测刷屏并禁言',
          hint: '开启后，主播下播时不计数，也不因刷屏禁言。开播状态未知时仍检测。',
          kind: 'bool',
          fallback: false,
        },
        {
          key: 'anchor_profile',
          label: '主播基本信息',
          hint: '写主播的内容方向、观众习惯和不能碰的话题。修改禁言尺度时，这段只作为参考。',
          kind: 'text',
          limit: 2000,
          fallback: '',
        },
        {
          key: 'ban_policy',
          label: '禁言尺度',
          hint: '默认尺度在输入框上方，悬停高亮，点击复制。留空则只用默认尺度；写了之后，冲突的地方以这里为准。',
          kind: 'text',
          limit: 8000,
          fallback: '',
          preset: DEFAULT_BAN_SCENES,
        },
        {
          key: 'fixed_danmu',
          label: '固定抽奖弹幕',
          hint: '每行一条。空行和少于 5 个字的行会忽略，行首行尾的空格和不可见字符会去掉。这些弹幕仍出现在弹幕列表里，但不会送给 AI，也不会计入刷屏。下面是人气红包和上舰红包的固定口令。天选时刻的口令由主播自己定，平台没有统一文案，需要的话按行加上。',
          kind: 'text',
          limit: 4000,
          fallback: DEFAULT_FIXED_DANMU,
        },
      ]
      const ADVANCED_FIELDS = [
        { key: 'auto_ban_enabled', label: '自动禁言', kind: 'bool', fallback: false },
        { key: 'ban_rate_limit_per_min', label: '每分钟禁言请求上限', kind: 'int', min: 1, max: 60, fallback: 10 },
        { key: 'ban_hour', label: '自动禁言时长（小时）', hint: '只有 0 会自动发送，表示本场。管理员指令里的时长单独生效。', kind: 'int', min: -1, max: 720, fallback: 0 },
        { key: 'whitelist_uids', label: '白名单 UID', kind: 'uids', fallback: [] },
        { key: 'temperature', label: '模型温度', kind: 'number', min: 0, max: 1, step: 0.1, fallback: 0.2 },
      ]
      const PRESET_FIELDS = TOP_FIELDS.filter((field) => field.key !== 'open_stats')

      function loopbackHref(value) {
        if (value === 'http://127.0.0.1:7001/' || value === 'http://127.0.0.1:7071/') return value
        if (value === 'http://127.0.0.1:7001' || value === 'http://127.0.0.1:7071') return value + '/'
        return undefined
      }

      function readSection(value) {
        const record = value && typeof value === 'object' ? value : {}
        const advanced = record.advanced && typeof record.advanced === 'object' ? record.advanced : {}
        const draft = {}
        for (const field of TOP_FIELDS) draft[field.key] = record[field.key] === undefined ? field.fallback : record[field.key]
        for (const field of ADVANCED_FIELDS) {
          draft[field.key] = advanced[field.key] === undefined ? field.fallback : advanced[field.key]
        }
        if (Array.isArray(draft.whitelist_uids)) draft.whitelist_uids = draft.whitelist_uids.join(', ')
        else draft.whitelist_uids = ''
        return draft
      }

      function parseDraft(draft) {
        const errors = {}
        const ops = []
        for (const field of TOP_FIELDS) {
          const parsed = parseField(field, draft[field.key], errors)
          if (parsed !== undefined) ops.push({ op: 'set', path: [field.key], value: parsed })
        }
        for (const field of ADVANCED_FIELDS) {
          const parsed = parseField(field, draft[field.key], errors)
          if (parsed !== undefined) ops.push({ op: 'set', path: ['advanced', field.key], value: parsed })
        }
        return { errors, ops }
      }

      function parseField(field, raw, errors) {
        if (field.kind === 'bool') return raw === true
        if (field.kind === 'uids') {
          const text = String(raw ?? '').trim()
          if (text === '') return []
          const uids = []
          for (const part of text.split(/[\s,]+/)) {
            if (part === '') continue
            if (!/^[1-9]\d*$/.test(part)) {
              errors[field.key] = '白名单 UID 必须是正整数，用逗号或空格分开'
              return undefined
            }
            if (uids.length >= 200) break
            uids.push(part)
          }
          return uids
        }
        if (field.kind === 'id') {
          const text = String(raw ?? '').trim()
          if (text === '' || text === '0') return ''
          if (!/^[1-9]\d*$/.test(text)) {
            errors[field.key] = '请填写数字'
            return undefined
          }
          return text
        }
        if (field.kind === 'text') return String(raw ?? '').slice(0, field.limit || 2000)
        if (field.kind === 'link') {
          const text = String(raw ?? '').trim()
          if (loopbackHref(text) === undefined) {
            errors[field.key] = '只接受 http://127.0.0.1:7001/ 或 http://127.0.0.1:7071/'
            return undefined
          }
          return loopbackHref(text)
        }
        const parsed = typeof raw === 'number' ? raw : Number(String(raw ?? '').trim())
        if (!Number.isFinite(parsed) || (field.kind === 'int' && !Number.isInteger(parsed))) {
          errors[field.key] = '请填写数字'
          return undefined
        }
        if (parsed < field.min || parsed > field.max) {
          errors[field.key] = '超出允许范围'
          return undefined
        }
        return field.kind === 'int' ? parsed : Math.round(parsed * 10) / 10
      }

      function CopyPreset(props) {
        const [tip, setTip] = React.useState('点击复制')
        function copy() {
          const text = props.text
          const done = () => setTip('已复制')
          if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
            navigator.clipboard.writeText(text).then(done, done)
            return
          }
          done()
        }
        return h('div', {
          'data-guard-default-policy': 'true',
          title: tip,
          role: 'button',
          tabIndex: 0,
          onMouseEnter: (event) => {
            setTip('点击复制')
            event.currentTarget.style.background = 'rgba(0,0,0,.06)'
          },
          onMouseLeave: (event) => {
            event.currentTarget.style.background = 'transparent'
          },
          onClick: copy,
          onKeyDown: (event) => {
            if (event.key !== 'Enter' && event.key !== ' ') return
            event.preventDefault()
            copy()
          },
          style: {
            cursor: 'pointer',
            whiteSpace: 'pre-wrap',
            border: '1px solid rgba(0,0,0,.12)',
            borderRadius: '8px',
            padding: '8px',
            fontSize: '12px',
            lineHeight: 1.45,
          },
        }, props.text)
      }

      function Field(props) {
        const field = props.field
        const value = props.value
        const onChange = props.onChange
        const inputId = 'bili-live-guard-' + field.key
        const control = field.kind === 'bool'
          ? h('input', {
            id: inputId,
            type: 'checkbox',
            checked: value === true,
            disabled: props.disabled,
            onChange: (event) => onChange(event.target.checked),
          })
          : field.kind === 'text'
            ? h('textarea', {
              id: inputId,
              rows: 5,
              value: value ?? '',
              disabled: props.disabled,
              onChange: (event) => onChange(event.target.value),
            })
            : h('input', {
              id: inputId,
              type: field.kind === 'link' || field.kind === 'uids' || field.kind === 'id' ? 'text' : 'number',
              value: value ?? '',
              min: field.min,
              max: field.max,
              step: field.kind === 'int' ? 1 : field.step,
              disabled: props.disabled,
              onChange: (event) => onChange(event.target.value),
            })
        const preset = field.preset
          ? h('div', { style: { display: 'grid', gap: '4px' } },
            h('span', { style: { fontSize: '12px' } }, '默认禁言尺度'),
            h(CopyPreset, { text: field.preset }),
          )
          : null
        const href = field.kind === 'link' ? loopbackHref(String(value ?? '')) : undefined
          return h('label', { 'data-guard-field': field.key, style: { display: 'grid', gap: '4px' } },
          h('span', null, field.label),
          field.hint ? h('span', { style: { opacity: 0.75, fontSize: '12px' } }, field.hint) : null,
          preset,
          href ? h('a', { href, target: '_blank', rel: 'noreferrer', 'data-guard-link': field.key }, href) : null,
          control,
          props.onRevise ? h('button', {
            type: 'button',
            'data-guard-revise-policy': 'true',
            disabled: props.disabled,
            onClick: props.onRevise,
            style: { justifySelf: 'start' },
          }, '修改禁言预设') : null,
          props.error ? h('span', { style: { color: 'var(--dsw-alias-danger, #e5484d)', fontSize: '12px' } }, props.error) : null,
        )
      }

      function parseCssColor(value) {
        const match = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*([\d.]+))?\s*\)$/.exec(value || '')
        if (!match) return null
        return {
          r: Number(match[1]),
          g: Number(match[2]),
          b: Number(match[3]),
          a: match[4] === undefined ? 1 : Number(match[4]),
        }
      }

      function luminance(color) {
        return (0.2126 * color.r + 0.7152 * color.g + 0.0722 * color.b) / 255
      }

      function mixToward(color, target, amount) {
        const channel = (value) => Math.round(value + (target - value) * amount)
        return { r: channel(color.r), g: channel(color.g), b: channel(color.b) }
      }

      function cssRgb(color) {
        return 'rgb(' + color.r + ', ' + color.g + ', ' + color.b + ')'
      }

      function hostSurface() {
        if (typeof document === 'undefined' || !document.body) return null
        const start = document.querySelector('[data-guard-config]') || document.body
        const text = window.getComputedStyle(start).color
        let node = start
        while (node) {
          const bg = parseCssColor(window.getComputedStyle(node).backgroundColor)
          if (bg && bg.a > 0.5) return { bg, text }
          node = node.parentElement
        }
        return { bg: null, text }
      }

      function dialogVars() {
        const host = hostSurface()
        const hostText = host ? parseCssColor(host.text) : null
        const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches
        const dark = host && host.bg ? luminance(host.bg) < 0.45 : prefersDark || (hostText ? luminance(hostText) > 0.65 : false)
        if (!dark) {
          return {
            '--guard-panel': '#ffffff',
            '--guard-text': '#1a1a1a',
            '--guard-input': '#ffffff',
            '--guard-border': 'rgba(0, 0, 0, 0.16)',
            '--guard-button': '#f3f3f3',
          }
        }
        const base = host && host.bg ? host.bg : { r: 28, g: 28, b: 28 }
        const panel = mixToward(base, 255, luminance(base) < 0.08 ? 0.1 : 0.06)
        const text = hostText && luminance(hostText) > 0.65 ? host.text : '#f5f5f5'
        return {
          '--guard-panel': cssRgb(panel),
          '--guard-text': text,
          '--guard-input': cssRgb(mixToward(panel, 255, 0.08)),
          '--guard-border': 'rgba(255, 255, 255, 0.22)',
          '--guard-button': cssRgb(mixToward(panel, 255, 0.16)),
        }
      }

      function ensureDialogStyle() {
        if (typeof document === 'undefined' || document.getElementById('bili-live-guard-dialog-style')) return
        const style = document.createElement('style')
        style.id = 'bili-live-guard-dialog-style'
        style.textContent = [
          '[data-guard-dialog] form { background: var(--guard-panel, #fff); color: var(--guard-text, #1a1a1a); }',
          '[data-guard-dialog] input, [data-guard-dialog] textarea, [data-guard-dialog] select { background: var(--guard-input, #fff); color: inherit; border: 1px solid var(--guard-border, rgba(0,0,0,.16)); border-radius: 6px; padding: 6px 8px; }',
          '[data-guard-dialog] input[type="checkbox"] { padding: 0; accent-color: currentColor; }',
          '[data-guard-dialog] button { background: var(--guard-button, #f3f3f3); color: inherit; border: 1px solid var(--guard-border, rgba(0,0,0,.16)); border-radius: 6px; padding: 4px 10px; }',
          '[data-guard-dialog] [data-guard-default-policy] { border-color: var(--guard-border, rgba(0,0,0,.16)); color: inherit; }',
        ].join('\n')
        document.head.appendChild(style)
      }

      let apiPort = 7001

      async function api(path, options) {
        const ports = apiPort === 7071 ? [7071, 7001] : [7001, 7071]
        let error = new Error('offline')
        for (const port of ports) {
          try {
            const response = await fetch('http://127.0.0.1:' + port + path, options)
            apiPort = port
            return response
          } catch (caught) {
            error = caught instanceof Error ? caught : error
          }
        }
        throw error
      }

      function liveText(state) {
        if (state === 'on') return '开播中'
        if (state === 'off') return '未开播'
        return '未知'
      }

      function presetValue(parsed) {
        const value = {}
        for (const item of parsed) value[item.key] = item.value
        return value
      }

      function parsePreset(draft) {
        const errors = {}
        const top = []
        for (const field of PRESET_FIELDS) {
          const parsed = parseField(field, draft[field.key], errors)
          if (parsed !== undefined) top.push({ key: field.key, value: parsed })
        }
        const advanced = []
        for (const field of ADVANCED_FIELDS) {
          const parsed = parseField(field, draft[field.key], errors)
          if (parsed !== undefined) advanced.push({ key: field.key, value: parsed })
        }
        return { errors, value: { ...presetValue(top), ...presetValue(advanced) } }
      }

      function draftFromPreset(preset) {
        const config = preset && preset.config ? preset.config : {}
        return readSection({ ...config, advanced: config })
      }

      const cellStyle = { borderBottom: '1px solid rgba(0,0,0,.08)', padding: '6px 8px', textAlign: 'left', fontSize: '13px' }

      function Dialog(props) {
        if (!props.open) return null
        ensureDialogStyle()
        return h('div', {
          role: 'dialog',
          'aria-modal': 'true',
          'data-guard-dialog': props.kind,
          style: {
            position: 'fixed',
            inset: 0,
            background: 'rgba(0,0,0,.35)',
            display: 'grid',
            placeItems: 'center',
            zIndex: 30,
            padding: '24px',
          },
        }, h('form', {
          onSubmit: (event) => {
            event.preventDefault()
            props.onOk()
          },
          style: {
            width: props.width || 'min(36rem, 100%)',
            maxHeight: '80vh',
            overflow: 'auto',
            borderRadius: '12px',
            ...dialogVars(),
            padding: '16px',
            display: 'grid',
            gap: '12px',
          },
        },
          h('strong', null, props.title),
          props.children,
          props.notice ? h('p', { style: { color: 'var(--dsw-alias-danger, #e5484d)', fontSize: '12px' } }, props.notice) : null,
          h('div', { style: { display: 'flex', gap: '8px', justifyContent: 'flex-end' } },
            h('button', { type: 'button', onClick: props.onCancel }, '取消'),
            h('button', { type: 'submit', disabled: props.busy }, '确定'),
          ),
        ))
      }

      function SectionHead(props) {
        return h('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' } },
          h('strong', null, props.title),
          h('button', { type: 'button', onClick: props.onAdd }, '新增'),
        )
      }

      function PresetTable(props) {
        const rows = props.presets.length === 0
          ? h('tr', null, h('td', { colSpan: 4, style: cellStyle }, '还没有预设'))
          : props.presets.map((preset) => h('tr', { key: preset.id, 'data-guard-preset': preset.id },
            h('td', { style: cellStyle }, preset.name),
            h('td', { style: cellStyle }, String(preset.config && preset.config.anchor_uid ? preset.config.anchor_uid : 0)),
            h('td', { style: cellStyle }, preset.roomId > 0 ? String(preset.roomId) : '—'),
            h('td', { style: cellStyle },
              h('button', { type: 'button', onClick: () => props.onEdit(preset) }, '修改'),
              ' ',
              h('button', { type: 'button', onClick: () => props.onDelete(preset) }, '删除'),
            ),
          ))
        return h('table', { 'data-guard-presets': 'true', style: { width: '100%', borderCollapse: 'collapse' } },
          h('thead', null, h('tr', null, ['预设名称', '主播uid', '直播间room_id', '操作'].map((label) => h('th', { key: label, style: cellStyle }, label)))),
          h('tbody', null, rows),
        )
      }

      function InstanceTable(props) {
        const rows = props.instances.length === 0
          ? h('tr', null, h('td', { colSpan: 5, style: cellStyle }, '还没有实例'))
          : props.instances.map((item) => h('tr', { key: item.id, 'data-guard-instance': item.id },
            h('td', { style: cellStyle }, item.id),
            h('td', { style: cellStyle }, item.presetName),
            h('td', { style: cellStyle }, liveText(item.liveState)),
            h('td', { style: cellStyle }, item.collectorLabel || '未连接'),
            h('td', { style: cellStyle }, h('button', { type: 'button', onClick: () => props.onDelete(item) }, '删除')),
          ))
        return h('table', { 'data-guard-instances': 'true', style: { width: '100%', borderCollapse: 'collapse' } },
          h('thead', null, h('tr', null, ['实例uuid', '预设名称', '开播状态', '监控运行状态', '操作'].map((label) => h('th', { key: label, style: cellStyle }, label)))),
          h('tbody', null, rows),
        )
      }

      function shownPolicy(value) {
        const text = String(value ?? '')
        return text.trim() === '' ? DEFAULT_BAN_SCENES : text
      }

      function PolicyRevise(props) {
        const current = shownPolicy(props.current)
        const [next, setNext] = React.useState('')
        const [instruction, setInstruction] = React.useState('')
        const [notice, setNotice] = React.useState('')
        const [pending, setPending] = React.useState('')
        const pendingLock = React.useRef('')
        const busy = pending !== ''
        async function run(mode) {
          const profile = String(props.profile ?? '')
          const request = instruction.trim()
          const fromProfile = mode === 'profile'
          if (pendingLock.current !== '') return
          if (fromProfile && profile.trim() === '') {
            setNotice('请先填写主播基本信息')
            return
          }
          if (!fromProfile && request === '') {
            setNotice('请填写要如何修改')
            return
          }
          pendingLock.current = mode
          setPending(mode)
          setNotice('')
          try {
            const response = await api('/api/v1/policy/preview', {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({
                policy: fromProfile && next.trim() !== '' ? next : current,
                instruction: fromProfile ? '' : request,
                profile,
                mode: fromProfile ? 'profile' : 'instruction',
              }),
            })
            const result = await response.json()
            if (!response.ok || typeof result.policy !== 'string' || result.policy.trim() === '') {
              setNotice(result.message || '没有生成新尺度')
              return
            }
            setNext(result.policy)
          } catch {
            setNotice('监控服务还没连上')
          } finally {
            pendingLock.current = ''
            setPending('')
          }
        }
        const column = (label, value, extra) => h('div', { style: { display: 'grid', gap: '4px', minWidth: 0, alignContent: 'start' } },
          h('span', null, label),
          h('textarea', {
            rows: 10,
            value,
            readOnly: extra.readOnly === true,
            'data-guard-policy-pane': extra.pane,
            onChange: extra.onChange,
          }),
          extra.footer || null,
        )
        return h(Dialog, {
          open: true,
          kind: 'policy-revise',
          title: '修改禁言预设',
          width: 'min(64rem, 100%)',
          busy,
          notice,
          onCancel: props.onCancel,
          onOk: () => {
            if (next.trim() === '') {
              setNotice('请先填写新的禁言尺度')
              return
            }
            props.onApply(next)
          },
        },
          h('div', { style: { display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', gap: '12px' } },
            column('当前尺度', current, { readOnly: true, pane: 'current' }),
            column('新禁言尺度', next, {
              pane: 'next',
              onChange: (event) => setNext(event.target.value),
              footer: h('button', {
                type: 'button',
                'data-guard-adapt-policy': 'true',
                disabled: busy,
                'aria-busy': pending === 'profile' ? 'true' : 'false',
                onClick: () => { void run('profile') },
                style: { justifySelf: 'start' },
              }, pending === 'profile' ? '生成中…' : '根据主播基本信息修改禁言尺度'),
            }),
          ),
          h('div', { style: { display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) auto', gap: '8px', alignItems: 'center' } },
            h('input', {
              'data-guard-policy-instruction': 'true',
              placeholder: '要如何修改？',
              value: instruction,
              maxLength: 2000,
              disabled: busy,
              onChange: (event) => setInstruction(event.target.value),
            }),
            h('button', {
              type: 'button',
              disabled: busy,
              'aria-busy': pending === 'instruction' ? 'true' : 'false',
              onClick: () => { void run('instruction') },
            }, pending === 'instruction' ? '生成中…' : '执行AI修改'),
          ),
        )
      }

      function PresetEditor(props) {
        const [draft, setDraft] = React.useState(() => props.draft)
        const [name, setName] = React.useState(props.name)
        const [errors, setErrors] = React.useState({})
        const [reviseOpen, setReviseOpen] = React.useState(false)
        function edit(key, value) {
          setDraft((current) => ({ ...current, [key]: value }))
        }
        const fields = (list) => list.map((field) => h(Field, {
          key: field.key,
          field,
          value: draft[field.key],
          error: errors[field.key],
          disabled: props.busy,
          onChange: (value) => edit(field.key, value),
          onRevise: field.key === 'ban_policy' ? () => setReviseOpen(true) : undefined,
        }))
        return h(React.Fragment, null, h(Dialog, {
          open: true,
          kind: props.presetId ? 'preset-edit' : 'preset-add',
          title: props.presetId ? '修改预设' : '新增预设',
          busy: props.busy,
          notice: props.notice,
          onCancel: props.onCancel,
          onOk: () => {
            const parsed = parsePreset(draft)
            setErrors(parsed.errors)
            if (Object.keys(parsed.errors).length > 0) return
            const alias = name.trim()
            if (alias === '') {
              props.onInvalid('请填写预设名称')
              return
            }
            props.onSubmit({ id: props.presetId, name: alias, ...parsed.value })
          },
        },
          h('label', { style: { display: 'grid', gap: '4px' } },
            h('span', null, '预设名称'),
            h('input', {
              id: 'bili-live-guard-preset-name',
              value: name,
              maxLength: 40,
              onChange: (event) => setName(event.target.value),
            }),
          ),
          fields(PRESET_FIELDS),
          h('details', { 'data-guard-advanced': 'true' },
            h('summary', null, '高级项'),
            fields(ADVANCED_FIELDS),
          ),
        ),
          reviseOpen ? h(PolicyRevise, {
            current: draft.ban_policy,
            profile: draft.anchor_profile,
            onCancel: () => setReviseOpen(false),
            onApply: (value) => {
              edit('ban_policy', value)
              setReviseOpen(false)
            },
          }) : null,
        )
      }

      function InstanceEditor(props) {
        const [presetId, setPresetId] = React.useState(props.presets[0] ? props.presets[0].id : '')
        return h(Dialog, {
          open: true,
          kind: 'instance-add',
          title: '新增实例',
          busy: props.busy,
          notice: props.notice,
          onCancel: props.onCancel,
          onOk: () => props.onSubmit(presetId),
        },
          h('label', { style: { display: 'grid', gap: '4px' } },
            h('span', null, '预设'),
            h('select', {
              'data-guard-preset-select': 'true',
              value: presetId,
              onChange: (event) => setPresetId(event.target.value),
            }, props.presets.map((preset) => h('option', { key: preset.id, value: preset.id }, preset.name))),
          ),
        )
      }

      function GuardDesk() {
        const [presets, setPresets] = React.useState([])
        const [instances, setInstances] = React.useState([])
        const [presetDialog, setPresetDialog] = React.useState(null)
        const [instanceOpen, setInstanceOpen] = React.useState(false)
        const [notice, setNotice] = React.useState('')
        const [busy, setBusy] = React.useState(false)

        const reload = React.useCallback(async () => {
          try {
            const [presetResponse, instanceResponse] = await Promise.all([
              api('/api/v1/presets'),
              api('/api/v1/instances'),
            ])
            if (!presetResponse.ok || !instanceResponse.ok) return
            const presetBody = await presetResponse.json()
            const instanceBody = await instanceResponse.json()
            setPresets(Array.isArray(presetBody.presets) ? presetBody.presets : [])
            setInstances(Array.isArray(instanceBody.instances) ? instanceBody.instances : [])
          } catch {
            /* the monitor process may still be starting */
          }
        }, [])

        React.useEffect(() => {
          void reload()
          const timer = setInterval(() => { void reload() }, 2000)
          return () => clearInterval(timer)
        }, [reload])

        async function submitPreset(body) {
          setBusy(true)
          setNotice('')
          try {
            const response = await api('/api/v1/presets', {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify(body),
            })
            const result = await response.json()
            if (!response.ok) {
              setNotice(result.message || '没有保存')
              return
            }
            setPresetDialog(null)
            await reload()
          } catch {
            setNotice('监控服务还没连上')
          } finally {
            setBusy(false)
          }
        }

        async function removePreset(preset) {
          setNotice('')
          try {
            const response = await api('/api/v1/presets/delete', {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({ id: preset.id }),
            })
            const result = await response.json()
            if (!response.ok) {
              setNotice(result.message || '没有删除')
              return
            }
            await reload()
          } catch {
            setNotice('监控服务还没连上')
          }
        }

        async function submitInstance(presetId) {
          setBusy(true)
          setNotice('')
          try {
            const response = await api('/api/v1/instances', {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({ presetId }),
            })
            const result = await response.json()
            if (!response.ok) {
              setNotice(result.message || '没有新增')
              return
            }
            setInstanceOpen(false)
            await reload()
          } catch {
            setNotice('监控服务还没连上')
          } finally {
            setBusy(false)
          }
        }

        async function removeInstance(item) {
          setNotice('')
          try {
            const response = await api('/api/v1/instances/delete', {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({ id: item.id }),
            })
            if (!response.ok) return
            await reload()
          } catch {
            setNotice('监控服务还没连上')
          }
        }

        return h('div', { 'data-guard-desk': 'true', style: { display: 'grid', gap: '16px' } },
          h('section', { style: { display: 'grid', gap: '8px' } },
            h(SectionHead, {
              title: '预设列表',
              onAdd: () => {
                setNotice('')
                setPresetDialog({ id: '', name: '', draft: readSection({}) })
              },
            }),
            h(PresetTable, {
              presets,
              onEdit: (preset) => {
                setNotice('')
                setPresetDialog({ id: preset.id, name: preset.name, draft: draftFromPreset(preset) })
              },
              onDelete: (preset) => { void removePreset(preset) },
            }),
          ),
          h('section', { style: { display: 'grid', gap: '8px' } },
            h(SectionHead, {
              title: '实例列表',
              onAdd: () => {
                setNotice('')
                if (presets.length === 0) {
                  setNotice('先保存一个预设')
                  return
                }
                setInstanceOpen(true)
              },
            }),
            h(InstanceTable, {
              instances,
              onDelete: (item) => { void removeInstance(item) },
            }),
          ),
          notice && !presetDialog && !instanceOpen ? h('p', { 'data-guard-notice': 'true', style: { color: 'var(--dsw-alias-danger, #e5484d)', fontSize: '12px' } }, notice) : null,
          presetDialog ? h(PresetEditor, {
            presetId: presetDialog.id,
            name: presetDialog.name,
            draft: presetDialog.draft,
            busy,
            notice,
            onInvalid: setNotice,
            onCancel: () => {
              setPresetDialog(null)
              setNotice('')
            },
            onSubmit: (body) => { void submitPreset(body) },
          }) : null,
          instanceOpen ? h(InstanceEditor, {
            presets,
            busy,
            notice,
            onCancel: () => {
              setInstanceOpen(false)
              setNotice('')
            },
            onSubmit: (presetId) => { void submitInstance(presetId) },
          }) : null,
        )
      }

      function StatsLink(props) {
        const snapshot = React.useSyncExternalStore(
          (listener) => props.scope.subscribe(listener),
          () => props.scope.getSnapshot(),
          () => props.scope.getSnapshot(),
        )
        const href = loopbackHref(String(readSection(snapshot.value).open_stats || '')) || 'http://127.0.0.1:7001/'
        return h('div', { 'data-guard-field': 'open_stats' },
          h('div', null, '打开统计页'),
          h('a', { href, target: '_blank', rel: 'noreferrer', 'data-guard-link': 'open_stats' }, href),
        )
      }

      return {
        name: PACKAGE_NAME,
        inject: ['slots', 'configForms'],
        apply(ctx) {
          const scope = ctx.configForms.get(ENTRY_ID)
          const page = (owner) => {
            if (owner && owner.view === 'summary') return null
            return h('div', { 'data-guard-config': ENTRY_ID, style: { display: 'grid', gap: '16px' } }, h(StatsLink, { scope }), h(GuardDesk))
          }
          ctx.effect(() => ctx.slots.inject('plugins.bundle.config', () => ctx.slots.register({
            name: 'plugins.bundle.config',
            key: PACKAGE_NAME,
          }, page)))
          ctx.effect(() => ctx.slots.inject('plugins.row.config', () => ctx.slots.register({
            name: 'plugins.row.config',
            key: ROW_KEY,
          }, page)))
        },
      }
    },
  })
})()
