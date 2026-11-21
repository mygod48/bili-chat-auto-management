import { App, Button, Checkbox, Dropdown, Empty, Input, List, Modal, Pagination, Segmented, Select, Space, Tag, Typography } from 'antd'
import { useState } from 'react'
import { messageDate } from '../format.ts'
import { useStickToBottom } from '../hooks/useStickToBottom.ts'
import type { AlertDanmu } from '../types.ts'
import { PriorDanmuButton } from './PriorDanmu.tsx'

const BAN_CHOICES = [
  { key: '2', label: '2小时' },
  { key: '4', label: '4小时' },
  { key: '24', label: '24小时' },
  { key: '0', label: '本场直播' },
  { key: '-1', label: '永久' },
]

export function BanDurationButton(props: { disabled?: boolean; label?: string; onPick: (hours: number) => void }) {
  const label = props.label ?? '封禁'
  return (
    <Dropdown
      disabled={props.disabled}
      menu={{
        items: BAN_CHOICES,
        onClick: ({ key }) => {
          props.onPick(Number(key))
        },
      }}
    >
      <Button size="small" disabled={props.disabled} aria-label={label}>
        {label}
      </Button>
    </Dropdown>
  )
}

const LEVELS = [
  { value: 'all', label: '全部等级' },
  { value: 'BANNED', label: 'BANNED' },
  { value: 'FLAGGED', label: 'FLAGGED' },
]

const CONFIDENCE = [
  { value: 'all', label: '全部级别' },
  { value: 'LOW', label: '低' },
  { value: 'LOW+', label: '低级及以上' },
  { value: 'MEDIUM', label: '中' },
  { value: 'MEDIUM+', label: '中级及以上' },
  { value: 'HIGH', label: '高' },
  { value: 'HIGH+', label: '高级及以上' },
]

type ConfidenceFilter = 'all' | 'LOW' | 'MEDIUM' | 'HIGH' | 'LOW+' | 'MEDIUM+' | 'HIGH+'

const CONFIDENCE_RANK: Record<string, number> = { LOW: 0, MEDIUM: 1, HIGH: 2 }

const PAGE_SIZE = 10

function matchesIdentity(item: AlertDanmu, query: string): boolean {
  const needle = query.trim().toLowerCase()
  if (needle === '') return true
  return item.uid.toLowerCase().includes(needle) || item.uname.toLowerCase().includes(needle)
}

function matchesConfidence(confidence: string, filter: ConfidenceFilter): boolean {
  if (filter === 'all') return true
  const rank = CONFIDENCE_RANK[confidence]
  if (rank === undefined) return false
  if (filter.endsWith('+')) {
    const floor = CONFIDENCE_RANK[filter.slice(0, -1)] ?? 0
    return rank >= floor
  }
  return confidence === filter
}

export interface PolicyEdit {
  msgIds: string[]
  section: 'BANNED' | 'IGNORE'
  line: string
  source?: string
}

export function policyCopy(section: 'BANNED' | 'IGNORE', kind: 'act' | 'unban'): { title: string; hint: string } {
  if (kind === 'unban') {
    return {
      title: '要把这次解禁写成策略吗？',
      hint:
        section === 'BANNED'
          ? '确定后会把这句话并入该主播的高风险（BANNED）策略。'
          : '确定后会把这句话并入该主播的 IGNORE 策略。',
    }
  }
  if (section === 'BANNED') {
    return {
      title: '要把这次禁言写成策略吗？',
      hint: '确定后会把这句话并入该主播的高风险（BANNED）策略，并作为这次禁言的原因。不记录则不写原因。',
    }
  }
  return {
    title: '要把这次忽略写成策略吗？',
    hint: '确定后会把这句话并入该主播的 IGNORE 策略。',
  }
}

export function PolicyPrompt(props: {
  edit: PolicyEdit | null
  saving: boolean
  kind: 'act' | 'unban'
  onCancel: () => void
  onOk: () => void
  onLine: (line: string) => void
  onSection?: (section: 'BANNED' | 'IGNORE') => void
}) {
  const copy = props.edit ? policyCopy(props.edit.section, props.kind) : null
  return (
    <Modal
      open={props.edit !== null}
      title={copy?.title}
      okText="确定"
      cancelText="不记录"
      confirmLoading={props.saving}
      onCancel={props.onCancel}
      onOk={props.onOk}
    >
      {props.kind === 'unban' && props.edit ? (
        <Segmented
          style={{ marginBottom: 12 }}
          value={props.edit.section}
          options={[
            { label: '封禁策略', value: 'BANNED' },
            { label: '忽略策略', value: 'IGNORE' },
          ]}
          onChange={(value) => {
            props.onSection?.(value === 'BANNED' ? 'BANNED' : 'IGNORE')
          }}
        />
      ) : null}
      <Typography.Paragraph type="secondary">{copy?.hint}</Typography.Paragraph>
      <Input.TextArea
        rows={4}
        maxLength={400}
        value={props.edit?.line ?? ''}
        onChange={(event) => {
          props.onLine(event.target.value)
        }}
      />
    </Modal>
  )
}

export function OpsPanel(props: {
  alerts: AlertDanmu[]
  busy: string
  onAct: (
    msgIds: string[],
    op: 'ban' | 'ignore',
    hours: number,
    draft: boolean,
  ) => Promise<{ ok: boolean; draft: string; message: string; appliedIds: string[] }>
  onPolicy: (msgIds: string[], section: 'BANNED' | 'IGNORE', line: string) => Promise<boolean>
}) {
  const { alerts, busy, onAct, onPolicy } = props
  const { message } = App.useApp()
  const [edit, setEdit] = useState<PolicyEdit | null>(null)
  const [saving, setSaving] = useState(false)

  async function act(msgIds: string[], op: 'ban' | 'ignore', hours: number, announce: boolean, draft: boolean): Promise<boolean> {
    const result = await onAct(msgIds, op, hours, draft)
    const applied = result.appliedIds.length > 0 ? result.appliedIds : result.ok ? msgIds : []
    if (applied.length === 0) {
      message.error(result.message || '没有完成')
      return false
    }
    if (announce) {
      if (result.ok) message.success(op === 'ban' ? '已封禁所选告警' : '已忽略所选告警')
      else message.warning(result.message || '有一部分没有完成')
    }
    if (draft) setEdit({ msgIds: applied, section: op === 'ban' ? 'BANNED' : 'IGNORE', line: result.draft })
    return true
  }

  return (
    <>
      <AlertList
        label="待处理告警弹幕"
        empty="没有待处理告警"
        alerts={alerts}
        busy={busy !== '' || saving}
        onBan={(msgIds, hours, announce, draft) => act(msgIds, 'ban', hours, announce, draft)}
        onIgnore={(msgIds, announce, draft) => act(msgIds, 'ignore', 0, announce, draft)}
      />
      <PolicyPrompt
        edit={edit}
        saving={saving}
        kind="act"
        onCancel={() => {
          if (!saving) setEdit(null)
        }}
        onOk={() => {
          if (!edit) return
          const current = edit
          setSaving(true)
          void onPolicy(current.msgIds, current.section, current.line).then((ok) => {
            setSaving(false)
            if (!ok) {
              message.error('策略没有写入')
              return
            }
            setEdit(null)
          })
        }}
        onLine={(line) => {
          setEdit((current) => (current ? { ...current, line } : current))
        }}
      />
    </>
  )
}

export function HandledPanel(props: { alerts: AlertDanmu[] }) {
  return <AlertList label="已处理告警弹幕" empty="没有已处理告警" alerts={props.alerts} busy={false} />
}

function AlertList(props: {
  label: string
  empty: string
  alerts: AlertDanmu[]
  busy: boolean
  onBan?: (msgIds: string[], hours: number, announce: boolean, draft: boolean) => Promise<boolean>
  onIgnore?: (msgIds: string[], announce: boolean, draft: boolean) => Promise<boolean>
}) {
  const { label, empty, alerts, busy, onBan, onIgnore } = props
  const [level, setLevel] = useState<'all' | 'BANNED' | 'FLAGGED'>('all')
  const [confidence, setConfidence] = useState<ConfidenceFilter>('all')
  const [query, setQuery] = useState('')
  const [page, setPage] = useState(1)
  const [batchMode, setBatchMode] = useState(false)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [acting, setActing] = useState(false)
  const shown = alerts.filter((item) => {
    if (level !== 'all' && item.verdict !== level) return false
    if (level === 'FLAGGED' && !matchesConfidence(item.confidence, confidence)) return false
    if (!matchesIdentity(item, query)) return false
    return true
  })
  const pageCount = Math.max(1, Math.ceil(shown.length / PAGE_SIZE))
  const currentPage = Math.min(page, pageCount)
  const pageItems = shown.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE)
  const picked = shown.filter((item) => item.msgId && selected.has(item.msgId))
  const locked = busy || acting
  const none = picked.length === 0
  const stick = useStickToBottom(pageItems.map((item) => `${item.msgId ?? ''}-${item.uid}-${item.ts}-${item.verdict}`).join('\n'))

  function leaveBatch() {
    setBatchMode(false)
    setSelected(new Set())
  }

  function selectShown() {
    setSelected(new Set(pageItems.map((item) => item.msgId ?? '').filter((id) => id !== '')))
  }

  async function run(op: 'ban' | 'ignore', hours: number, draft: boolean) {
    const ids = picked.map((item) => item.msgId ?? '').filter((id) => id !== '')
    if (ids.length === 0 || locked) return
    setActing(true)
    const done = op === 'ban' ? await onBan?.(ids, hours, true, draft) : await onIgnore?.(ids, true, draft)
    setActing(false)
    if (done) leaveBatch()
  }

  return (
    <section className="pane pane-fill" aria-label={label}>
      <div className="pane-head">
        <Typography.Title level={5} className="pane-head-title">
          {label}
        </Typography.Title>
        <Select
          size="small"
          aria-label="封禁等级"
          value={level}
          style={{ width: 120 }}
          options={LEVELS}
            onChange={(value: 'all' | 'BANNED' | 'FLAGGED') => {
            setLevel(value)
            setPage(1)
            if (value !== 'FLAGGED') setConfidence('all')
          }}
        />
        {level === 'FLAGGED' ? (
          <Select
            size="small"
            aria-label="FLAGGED 级别"
            value={confidence}
            style={{ width: 140 }}
            options={CONFIDENCE}
            onChange={(value: ConfidenceFilter) => {
              setConfidence(value)
              setPage(1)
            }}
          />
        ) : null}
        <Input
          size="small"
          allowClear
          aria-label="搜索 UID 或昵称"
          placeholder="搜索 UID 或昵称"
          value={query}
          style={{ width: 180 }}
          onChange={(event) => {
            setQuery(event.target.value)
            setPage(1)
          }}
        />
        {onBan && onIgnore ? (
          <div className="pane-head-actions">
            {batchMode ? (
              <>
                <Button size="small" disabled={locked || pageItems.every((item) => !item.msgId)} onClick={selectShown}>
                  全选
                </Button>
                <BanDurationButton
                  label="直接禁言"
                  disabled={none || locked}
                  onPick={(hours) => {
                    void run('ban', hours, false)
                  }}
                />
                <BanDurationButton
                  label="禁言并添加规则"
                  disabled={none || locked}
                  onPick={(hours) => {
                    void run('ban', hours, true)
                  }}
                />
                <Button
                  size="small"
                  disabled={none || locked}
                  onClick={() => {
                    void run('ignore', 0, true)
                  }}
                >
                  忽略并添加规则
                </Button>
                <Button
                  size="small"
                  disabled={none || locked}
                  onClick={() => {
                    void run('ignore', 0, false)
                  }}
                >
                  直接忽略
                </Button>
                <Button size="small" disabled={acting} onClick={leaveBatch}>
                  取消
                </Button>
              </>
            ) : (
              <Button
                size="small"
                onClick={() => {
                  setBatchMode(true)
                }}
              >
                批量处理
              </Button>
            )}
          </div>
        ) : null}
      </div>
      <div className="scroll-list" ref={stick.ref} onScroll={stick.onScroll}>
        {shown.length === 0 ? (
          <Empty description={alerts.length === 0 ? empty : '没有符合筛选的告警'} />
        ) : (
          <List
            dataSource={pageItems}
            rowKey={(item) => `${item.msgId ?? ''}-${item.uid}-${item.ts}-${item.verdict}-${item.text}`}
            renderItem={(item) => (
              <List.Item>
                <div className="alert-row">
                  {batchMode ? (
                    <Checkbox
                      aria-label="选择这条告警"
                      disabled={!item.msgId || acting}
                      checked={Boolean(item.msgId && selected.has(item.msgId))}
                      onChange={(event) => {
                        const msgId = item.msgId ?? ''
                        if (msgId === '') return
                        setSelected((current) => {
                          const next = new Set(current)
                          if (event.target.checked) next.add(msgId)
                          else next.delete(msgId)
                          return next
                        })
                      }}
                    />
                  ) : null}
                  <Space direction="vertical" size={4} style={{ flex: 1, minWidth: 0 }}>
                    <Typography.Text strong>
                      {item.verdict} / {item.confidence}
                      {item.handlingLabel && item.resultLabel
                        ? ` · 处理方式：${item.handlingLabel} · 处理结果：${item.resultLabel}`
                        : ''}
                    </Typography.Text>
                    <Typography.Text>{item.reason || '（没有原因）'}</Typography.Text>
                    {onBan && item.aiOpinion ? <Tag color="geekblue">{item.aiOpinion}</Tag> : null}
                    <Typography.Text type="secondary">
                      {messageDate(item.ts).toLocaleString()} {item.uid} {item.uname || ''}
                    </Typography.Text>
                    <Typography.Paragraph style={{ margin: 0 }}>{item.text}</Typography.Paragraph>
                    {onBan && onIgnore && item.msgId && !batchMode ? (
                      <Space wrap>
                        <BanDurationButton
                          label="直接禁言"
                          disabled={locked}
                          onPick={(hours) => {
                            void onBan([item.msgId ?? ''], hours, false, false)
                          }}
                        />
                        <BanDurationButton
                          label="禁言并添加规则"
                          disabled={locked}
                          onPick={(hours) => {
                            void onBan([item.msgId ?? ''], hours, false, true)
                          }}
                        />
                        <Button
                          size="small"
                          disabled={locked}
                          onClick={() => {
                            void onIgnore([item.msgId ?? ''], false, true)
                          }}
                        >
                          忽略并添加规则
                        </Button>
                        <Button
                          size="small"
                          disabled={locked}
                          onClick={() => {
                            void onIgnore([item.msgId ?? ''], false, false)
                          }}
                        >
                          直接忽略
                        </Button>
                      </Space>
                    ) : null}
                  </Space>
                  <PriorDanmuButton rows={item.prior ?? []} />
                </div>
              </List.Item>
            )}
          />
        )}
      </div>
      {shown.length > PAGE_SIZE ? (
        <Pagination
          size="small"
          current={currentPage}
          total={shown.length}
          pageSize={PAGE_SIZE}
          showSizeChanger={false}
          onChange={(next) => {
            setPage(next)
          }}
        />
      ) : null}
    </section>
  )
}
