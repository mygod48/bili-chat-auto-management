import { App, Button, Empty, Input, List, Pagination, Segmented, Space, Typography } from 'antd'
import { useEffect, useRef, useState } from 'react'
import { fetchRoomPage, fetchRoomScan, postAlertPolicy, postDraft, postUnban } from '../api.ts'
import type { RoomBanRow, RoomPage, SessionBan } from '../types.ts'
import { PolicyPrompt, type PolicyEdit } from './OpsPanel.tsx'
import { PriorDanmuButton } from './PriorDanmu.tsx'

type BanMode = 'session' | 'room'

function delay(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = window.setTimeout(resolve, ms)
    signal.addEventListener(
      'abort',
      () => {
        window.clearTimeout(timer)
        reject(new DOMException('aborted', 'AbortError'))
      },
      { once: true },
    )
  })
}

export function BanPanel(props: {
  sessionBans: SessionBan[]
  roomBanTick: number
  roomBanComplete: boolean
  instanceId: string
}) {
  const { sessionBans, roomBanTick, roomBanComplete, instanceId } = props
  const [mode, setMode] = useState<BanMode>('session')
  const [rows, setRows] = useState<RoomBanRow[]>([])
  const [note, setNote] = useState('')
  const [page, setPage] = useState(1)
  const [pages, setPages] = useState(1)
  const [searching, setSearching] = useState(false)
  const [query, setQuery] = useState('')
  const [edit, setEdit] = useState<PolicyEdit | null>(null)
  const [saving, setSaving] = useState(false)
  const [unbanning, setUnbanning] = useState('')
  const { message } = App.useApp()
  const modeRef = useRef(mode)
  const hoverRef = useRef(false)
  const searchingRef = useRef(searching)
  const pageRef = useRef(page)
  const roomAtRef = useRef(0)
  const seenTick = useRef<number | null>(null)
  const abortRef = useRef<AbortController | null>(null)
  const searchTimer = useRef(0)
  const alive = useRef(true)

  useEffect(() => {
    modeRef.current = mode
    searchingRef.current = searching
    pageRef.current = page
  }, [mode, page, searching])

  async function loadRoom(nextPage: number) {
    const body = await fetchRoomPage(nextPage, instanceId)
    if (!alive.current || modeRef.current !== 'room' || searchingRef.current) return
    roomAtRef.current = Date.now()
    const current = body.page || nextPage
    setPage(current)
    setPages(body.totalPage || 1)
    if (!body.ok) {
      setRows([])
      setNote(body.message || '禁言列表没有读到')
      return
    }
    setRows(body.rows ?? [])
    setNote('')
  }

  async function runSearch(text: string) {
    abortRef.current?.abort()
    const abort = new AbortController()
    abortRef.current = abort
    setSearching(true)
    searchingRef.current = true
    const found: RoomBanRow[] = []
    let scanPage = 1
    setRows([])
    setNote('正在搜索第 1 页')
    try {
      while (!abort.signal.aborted) {
        let body: RoomPage
        try {
          body = await fetchRoomScan(scanPage, text, abort.signal, instanceId)
        } catch {
          if (abort.signal.aborted) return
          setNote('搜索中断')
          break
        }
        if (abort.signal.aborted || modeRef.current !== 'room') return
        found.push(...(body.rows ?? []))
        setRows([...found])
        setNote(body.hasMore ? `正在搜索第 ${scanPage} 页` : '')
        if (!body.ok || !body.hasMore) break
        scanPage += 1
        await delay(500, abort.signal)
      }
    } catch {
      if (!abort.signal.aborted) setNote('搜索中断')
    } finally {
      if (!abort.signal.aborted) {
        searchingRef.current = false
        setSearching(false)
      }
    }
  }

  useEffect(() => {
    alive.current = true
    const timer = window.setInterval(() => {
      if (modeRef.current !== 'room' || hoverRef.current || searchingRef.current) return
      if (Date.now() - roomAtRef.current < 60_000) return
      void loadRoom(pageRef.current || 1)
    }, 5000)
    return () => {
      alive.current = false
      window.clearInterval(timer)
      abortRef.current?.abort()
      window.clearTimeout(searchTimer.current)
    }
  }, [])

  useEffect(() => {
    let ignore = false
    if (seenTick.current === null) {
      seenTick.current = roomBanTick
      return
    }
    if (seenTick.current === roomBanTick) return
    seenTick.current = roomBanTick
    if (!roomBanComplete || modeRef.current !== 'room' || hoverRef.current || searchingRef.current) return
    const requested = pageRef.current || 1
    void fetchRoomPage(requested, instanceId).then((body) => {
      if (ignore || !alive.current || modeRef.current !== 'room' || searchingRef.current) return
      roomAtRef.current = Date.now()
      setPage(body.page || requested)
      setPages(body.totalPage || 1)
      if (!body.ok) {
        setRows([])
        setNote(body.message || '禁言列表没有读到')
        return
      }
      setRows(body.rows ?? [])
      setNote('')
    })
    return () => {
      ignore = true
    }
  }, [roomBanComplete, roomBanTick])

  function showSession() {
    abortRef.current?.abort()
    searchingRef.current = false
    modeRef.current = 'session'
    setSearching(false)
    setMode('session')
    setNote('')
  }

  function showRoom() {
    modeRef.current = 'room'
    setMode('room')
    void loadRoom(pageRef.current || 1)
  }

  async function unban(item: SessionBan) {
    if (unbanning !== '' || saving) return
    setUnbanning(item.uid)
    try {
      const result = await postUnban(instanceId, item.uid, item.text)
      if (!result.ok) {
        message.error(result.message || '没有解禁')
        return
      }
      setEdit({ msgIds: item.msgId ? [item.msgId] : [], section: 'IGNORE', line: result.draft, source: item.text })
    } catch {
      message.error('没有解禁')
    } finally {
      setUnbanning('')
    }
  }

  function submitSearch() {
    window.clearTimeout(searchTimer.current)
    searchTimer.current = window.setTimeout(() => {
      const text = query.trim()
      if (!text) {
        abortRef.current?.abort()
        searchingRef.current = false
        setSearching(false)
        void loadRoom(1)
        return
      }
      void runSearch(text)
    }, 1000)
  }

  return (
    <section
      className="pane pane-fill"
      aria-label="禁言用户"
      onMouseEnter={() => {
        hoverRef.current = true
      }}
      onMouseLeave={() => {
        hoverRef.current = false
      }}
    >
      <Typography.Title level={5}>禁言用户</Typography.Title>
      <Segmented
        value={mode}
        options={[
          { label: '本场直播', value: 'session' },
          { label: '本直播间', value: 'room' },
        ]}
        onChange={(value) => {
          if (value === 'session') showSession()
          else showRoom()
        }}
      />
      {mode === 'room' ? (
        <Space.Compact>
          <Input
            maxLength={80}
            value={query}
            placeholder="搜索用户名、UID 或弹幕"
            onChange={(event) => {
              setQuery(event.target.value)
            }}
            onPressEnter={submitSearch}
          />
          <Button type="primary" onClick={submitSearch}>
            搜索
          </Button>
        </Space.Compact>
      ) : null}
      {note ? <Typography.Text type="secondary">{note}</Typography.Text> : null}
      <div className="scroll-list">
        {mode === 'session' ? (
          sessionBans.length === 0 ? (
            <Empty description="还没有禁言记录" />
          ) : (
            <List
              dataSource={sessionBans}
              rowKey={(item) => `${item.uid}-${item.createdAt}-${item.reason}`}
              renderItem={(item) => (
                <List.Item>
                  <Space direction="vertical" size={4}>
                    <Space size={4} align="center">
                      <Typography.Text type="secondary">
                        {new Date(item.createdAt).toLocaleString()} {item.uid} {item.uname || ''}
                      </Typography.Text>
                      <PriorDanmuButton rows={item.prior ?? []} />
                    </Space>
                    <Typography.Text>{item.text || '（没有对应弹幕）'}</Typography.Text>
                    <Typography.Text type="secondary">{item.reason || '（没有记录理由）'}</Typography.Text>
                    <Button
                      size="small"
                      disabled={unbanning !== '' || saving}
                      onClick={() => {
                        void unban(item)
                      }}
                    >
                      解禁用户
                    </Button>
                  </Space>
                </List.Item>
              )}
            />
          )
        ) : rows.length === 0 ? (
          <Empty description={searching ? '还没有匹配' : '这个直播间还没有禁言用户'} />
        ) : (
          <List
            dataSource={rows}
            rowKey={(item) => (item.recordId ? String(item.recordId) : `${item.uid}-${item.at ?? ''}-${item.text ?? ''}`)}
            renderItem={(item) => {
              const who = item.operatorName
                ? `  ·  ${item.operatorName}${item.role ? `（${item.role}）` : ''}`
                : ''
              return (
                <List.Item>
                  <Space direction="vertical" size={4}>
                    <Space size={4} align="center">
                      <Typography.Text type="secondary">
                        {item.at || ''} {item.uid} {item.uname || ''}
                      </Typography.Text>
                      <PriorDanmuButton rows={item.prior ?? []} />
                    </Space>
                    <Typography.Text>
                      {item.kind === 'danmaku' ? '弹幕禁言' : '直接禁言'}
                      {who}
                    </Typography.Text>
                    {item.text ? <Typography.Text>{item.text}</Typography.Text> : null}
                  </Space>
                </List.Item>
              )
            }}
          />
        )}
      </div>
      {mode === 'room' && !searching ? (
        <Pagination
          current={page}
          total={Math.max(1, pages) * 10}
          pageSize={10}
          showSizeChanger={false}
          onChange={(next) => {
            void loadRoom(next)
          }}
        />
      ) : null}
      <PolicyPrompt
        edit={edit}
        saving={saving}
        kind="unban"
        onCancel={() => {
          if (!saving) setEdit(null)
        }}
        onOk={() => {
          if (!edit) return
          const current = edit
          setSaving(true)
          void postAlertPolicy(instanceId, current.msgIds, current.section, current.line).then((ok) => {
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
        onSection={(section) => {
          const source = edit?.source ?? ''
          setEdit((current) => (current ? { ...current, section } : current))
          void postDraft(instanceId, section, source).then((result) => {
            setEdit((current) => (current && current.section === section ? { ...current, line: result.draft } : current))
          })
        }}
      />
    </section>
  )
}
