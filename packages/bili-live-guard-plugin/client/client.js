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
  const DEFAULT_BAN_SCENES = 'REMOVED：明确的人身攻击、侮辱、诅咒或威胁。这是会进入自动禁言的高强度。拿不准时用 FLAGGED，并且不要把信心写成 HIGH。\nFLAGGED：广告、导流、招商、站外联系方式。只告警，不因为这一档自动禁言。\n不要判成 REMOVED：反讽、玩梗、复读口头禅、引用别人的话并表示反对、普通弹幕、打招呼、感叹。'

  loader.load({
    id: PACKAGE_NAME,
    factory: function (require) {
      const React = require('react')
      const h = React.createElement

      const TOP_FIELDS = [
        { key: 'open_stats', label: '打开统计页', kind: 'link', fallback: 'http://127.0.0.1:7001/' },
        { key: 'anchor_uid', label: '主播 UID', kind: 'int', min: 0, max: Number.MAX_SAFE_INTEGER, fallback: 0 },
        { key: 'spam_window_seconds', label: '刷屏时间窗（秒）', kind: 'int', min: 1, max: 120, fallback: 10 },
        { key: 'spam_msg_count_threshold', label: '刷屏条数', kind: 'int', min: 1, max: 40, fallback: 5 },
        {
          key: 'ban_policy',
          label: '禁言尺度',
          hint: '默认尺度在输入框上方，悬停高亮，点击复制。留空则只用默认尺度；写了之后，冲突的地方以这里为准。',
          kind: 'text',
          fallback: '',
          preset: DEFAULT_BAN_SCENES,
        },
      ]
      const ADVANCED_FIELDS = [
        { key: 'auto_ban_enabled', label: '自动禁言', kind: 'bool', fallback: false },
        { key: 'ban_rate_limit_per_min', label: '每分钟禁言请求上限', kind: 'int', min: 1, max: 60, fallback: 10 },
        { key: 'ban_hour', label: '自动禁言时长（小时）', hint: '只有 0 会自动发送，表示本场。管理员指令里的时长单独生效。', kind: 'int', min: -1, max: 720, fallback: 0 },
        { key: 'whitelist_uids', label: '白名单 UID', kind: 'uids', fallback: [] },
        { key: 'temperature', label: '模型温度', kind: 'number', min: 0, max: 1, step: 0.1, fallback: 0.2 },
      ]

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
            if (!/^[1-9]\d*$/.test(part) || !Number.isSafeInteger(Number(part))) {
              errors[field.key] = '白名单 UID 必须是正整数，用逗号或空格分开'
              return undefined
            }
            if (uids.length >= 200) break
            uids.push(Number(part))
          }
          return uids
        }
        if (field.kind === 'text') return String(raw ?? '').slice(0, 2000)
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
              type: field.kind === 'link' || field.kind === 'uids' ? 'text' : 'number',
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
          props.error ? h('span', { style: { color: 'var(--dsw-alias-danger, #e5484d)', fontSize: '12px' } }, props.error) : null,
        )
      }

      function collectorLabel(status) {
        if (status === 'connected') return '已连接'
        if (status === 'reconnecting') return '重新连接中'
        if (status === 'failed') return '连接失败'
        return '未连接'
      }

      function LiveStatus() {
        const [view, setView] = React.useState({ label: '未连接', port: null })
        React.useEffect(() => {
          let stop = false
          async function pull() {
            for (const port of [7001, 7071]) {
              try {
                const response = await fetch('http://127.0.0.1:' + port + '/api/v1/stats')
                if (!response.ok) continue
                const payload = await response.json()
                if (stop) return
                setView({ label: collectorLabel(payload.overview && payload.overview.collector), port })
                return
              } catch {
                /* try the fallback port */
              }
            }
            if (!stop) setView({ label: '未连接', port: null })
          }
          void pull()
          const timer = setInterval(() => { void pull() }, 1000)
          return () => {
            stop = true
            clearInterval(timer)
          }
        }, [])
        async function command(action) {
          const port = view.port || 7001
          const ports = port === 7071 ? [7071, 7001] : [7001, 7071]
          for (const candidate of ports) {
            try {
              const response = await fetch('http://127.0.0.1:' + candidate + '/api/v1/runtime', {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({ action }),
              })
              if (response.ok || response.status === 409) return
            } catch {
              /* try the fallback port */
            }
          }
        }
        return h('section', { 'data-guard-live': view.label, style: { display: 'grid', gap: '8px' } },
          h('strong', null, '弹幕连接情况：' + view.label),
          h('div', { style: { display: 'flex', gap: '8px', flexWrap: 'wrap' } },
            h('button', { type: 'button', onClick: () => { void command('connect-danmu') } }, '连接直播间弹幕'),
            h('button', { type: 'button', onClick: () => { void command('disconnect-danmu') } }, '断开直播间弹幕'),
          ),
        )
      }

      function GuardConfigForm(props) {
        const scope = props.scope
        const snapshot = React.useSyncExternalStore(
          (listener) => scope.subscribe(listener),
          () => scope.getSnapshot(),
          () => scope.getSnapshot(),
        )
        const [draft, setDraft] = React.useState(() => readSection(snapshot.value))
        const [dirty, setDirty] = React.useState(false)
        const [errors, setErrors] = React.useState({})
        const [notice, setNotice] = React.useState('')
        const revision = snapshot.revision
        React.useEffect(() => {
          if (dirty) return
          setDraft(readSection(snapshot.value))
          setErrors({})
        }, [dirty, revision, snapshot.value])

        function edit(key, value) {
          setDirty(true)
          setNotice('')
          setDraft((current) => ({ ...current, [key]: value }))
        }

        async function save() {
          const parsed = parseDraft(draft)
          setErrors(parsed.errors)
          if (Object.keys(parsed.errors).length > 0) return
          setNotice('保存中…')
          const accepted = await scope.mutate(parsed.ops, revision)
          if (!accepted) {
            setNotice('没有保存。页面上的值和当前配置不一致，或这个部署不接受写入。')
            return
          }
          setDirty(false)
          setNotice('已保存')
        }

        const disabled = snapshot.writable !== true || snapshot.status !== 'ready'
        const fields = (list) => list.map((field) => h(Field, {
          key: field.key,
          field,
          value: draft[field.key],
          error: errors[field.key],
          disabled,
          onChange: (value) => edit(field.key, value),
        }))
        return h('form', {
          'data-guard-config': ENTRY_ID,
          'data-guard-status': snapshot.status,
          onSubmit: (event) => {
            event.preventDefault()
            void save()
          },
          style: { display: 'grid', gap: '12px', maxWidth: '36rem' },
        },
          snapshot.status === 'ready' ? null : h('p', { style: { opacity: 0.75, fontSize: '12px' } }, '配置还没有从 Harness 读到。插件在运行时，保存会在配置服务就绪后可用。'),
          fields(TOP_FIELDS),
          h('details', { 'data-guard-advanced': 'true' },
            h('summary', null, '高级项'),
            fields(ADVANCED_FIELDS),
          ),
          h('button', { type: 'submit', disabled: disabled || !dirty }, '保存'),
          notice ? h('p', { 'data-guard-notice': 'true', style: { opacity: 0.75, fontSize: '12px' } }, notice) : null,
        )
      }

      return {
        name: PACKAGE_NAME,
        inject: ['slots', 'configForms'],
        apply(ctx) {
          const scope = ctx.configForms.get(ENTRY_ID)
          const page = (owner) => {
            if (owner && owner.view === 'summary') return null
            return h('div', { style: { display: 'grid', gap: '16px' } }, h(LiveStatus), h(GuardConfigForm, { scope }))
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
