import { DownloadOutlined } from '@ant-design/icons'
import { Button, Drawer, Input, List, Space, Typography } from 'antd'
import { useEffect, useRef, useState } from 'react'
import { postAdmin } from '../api.ts'
import { logFileName } from '../format.ts'
import { useStickToBottom } from '../hooks/useStickToBottom.ts'
import type { ChatTurn } from '../types.ts'

function logRows(lines: string[]): Array<{ key: string; line: string }> {
  const seen = new Map<string, number>()
  return lines.map((line) => {
    const count = seen.get(line) ?? 0
    seen.set(line, count + 1)
    return { key: `${line}#${count}`, line }
  })
}

export function AdminDrawer(props: {
  open: boolean
  logs: string[]
  busy: string
  onBusy: (action: string) => void
  onClose: () => void
  onDone: () => Promise<void>
  instanceId: string
}) {
  const { open, logs, busy, onBusy, onClose, onDone, instanceId } = props
  const [chat, setChat] = useState<ChatTurn[]>([])
  const [draft, setDraft] = useState('')
  const nextId = useRef(1)
  const [width, setWidth] = useState(() => Math.min(800, window.innerWidth * 0.4))
  const logStick = useStickToBottom(logs.join('\n'))

  useEffect(() => {
    const onResize = () => {
      setWidth(Math.min(800, window.innerWidth * 0.4))
    }
    window.addEventListener('resize', onResize)
    return () => {
      window.removeEventListener('resize', onResize)
    }
  }, [])

  function trimTurns(items: ChatTurn[]): ChatTurn[] {
    const users = items.filter((item) => item.role === 'user')
    if (users.length <= 50) return items
    return items.slice(2)
  }

  async function send() {
    const command = draft.trim()
    if (!command || busy !== '') return
    const history = chat.slice(-6).map((item) => ({ role: item.role, content: item.content }))
    const userTurn: ChatTurn = { id: String(nextId.current), role: 'user', content: command }
    nextId.current += 1
    setChat((items) => trimTurns([...items, userTurn]))
    setDraft('')
    onBusy('admin')
    try {
      const body = await postAdmin(command, history, instanceId)
      const reply = typeof body.reply === 'string' ? body.reply : '没有回复'
      setChat((items) => trimTurns([...items, { id: String(nextId.current), role: 'assistant', content: reply }]))
      nextId.current += 1
    } catch {
      setChat((items) => trimTurns([...items, { id: String(nextId.current), role: 'assistant', content: '命令没有送到服务端' }]))
      nextId.current += 1
    } finally {
      onBusy('')
      await onDone()
    }
  }

  function downloadLogs() {
    const blob = new Blob([logs.join('\n')], { type: 'text/plain;charset=utf-8' })
    const link = document.createElement('a')
    const url = URL.createObjectURL(blob)
    link.href = url
    link.download = logFileName(new Date())
    link.click()
    URL.revokeObjectURL(url)
  }

  return (
    <Drawer
      title="管理员界面"
      open={open}
      onClose={onClose}
      width={width}
      forceRender
    >
      <Space direction="vertical" size={16} style={{ width: '100%' }}>
        <div>
          <Typography.Title level={5}>管理员指令</Typography.Title>
          <List
            dataSource={chat}
            rowKey={(item) => String(item.id)}
            locale={{ emptyText: '还没有指令' }}
            renderItem={(item) => (
              <List.Item key={item.id}>
                <Typography.Text>
                  {item.role === 'user' ? '管理员：' : '模型：'}
                  {item.content}
                </Typography.Text>
              </List.Item>
            )}
          />
          <form
            onSubmit={(event) => {
              event.preventDefault()
              void send()
            }}
          >
            <Space.Compact style={{ width: '100%' }}>
              <Input
                maxLength={2000}
                value={draft}
                placeholder="例如：禁言 123456"
                onChange={(event) => {
                  setDraft(event.target.value)
                }}
              />
              <Button type="primary" htmlType="submit" disabled={busy !== ''}>
                发送
              </Button>
            </Space.Compact>
          </form>
        </div>
        <div>
          <Space>
            <Typography.Title level={5} style={{ margin: 0 }}>
              服务端日志
            </Typography.Title>
            <Button aria-label="下载日志" icon={<DownloadOutlined />} onClick={downloadLogs} />
          </Space>
          <div className="scroll-list" ref={logStick.ref} onScroll={logStick.onScroll}>
            <List
              dataSource={logRows(logs)}
              rowKey={(item) => item.key}
              renderItem={(item) => (
                <List.Item>
                  <Typography.Text>{item.line}</Typography.Text>
                </List.Item>
              )}
            />
          </div>
        </div>
      </Space>
    </Drawer>
  )
}
