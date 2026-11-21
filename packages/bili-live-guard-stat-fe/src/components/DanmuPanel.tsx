import { App, Button, Empty, List, Modal, Space, Typography } from 'antd'
import { useState } from 'react'
import { postAlertPolicy, postBan } from '../api.ts'
import { aroundDanmu, messageDate } from '../format.ts'
import { useStickToBottom } from '../hooks/useStickToBottom.ts'
import type { DanmuRow } from '../types.ts'
import { BanDurationButton, PolicyPrompt, type PolicyEdit } from './OpsPanel.tsx'

export function DanmuPanel(props: { rows: DanmuRow[]; instanceId: string }) {
  const rows = props.rows.slice(-200)
  const stick = useStickToBottom(rows.map((row) => `${row.uid}-${row.ts}-${row.text}`).join('\n'))
  const { message } = App.useApp()
  const [picked, setPicked] = useState<{ row: DanmuRow; around: Array<{ row: DanmuRow; current: boolean }> } | null>(null)
  const [banning, setBanning] = useState(false)
  const [edit, setEdit] = useState<PolicyEdit | null>(null)
  const [saving, setSaving] = useState(false)

  async function ban(hours: number) {
    if (!picked || banning || saving) return
    const current = picked
    setBanning(true)
    try {
      const result = await postBan(props.instanceId, current.row.uid, current.row.uname, current.row.text, hours)
      if (!result.ok) {
        message.error(result.message || '没有完成')
        return
      }
      setPicked(null)
      setEdit({ msgIds: [], section: 'BANNED', line: result.draft, source: current.row.text })
    } catch {
      message.error('没有完成')
    } finally {
      setBanning(false)
    }
  }

  const medal = picked?.row.medalLevel
  return (
    <section className="pane pane-fill" aria-label="实时弹幕">
      <Typography.Title level={5}>实时弹幕</Typography.Title>
      <div className="scroll-list" ref={stick.ref} onScroll={stick.onScroll}>
        {rows.length === 0 ? (
          <Empty description="还没有弹幕" />
        ) : (
          <List
            dataSource={rows}
            rowKey={(item) => `${item.uid}-${item.ts}-${item.text}`}
            renderItem={(item, index) => (
              <List.Item>
                <div className="alert-row">
                  <List.Item.Meta
                    style={{ flex: 1, minWidth: 0 }}
                    title={`${messageDate(item.ts).toLocaleTimeString()}  ${item.uid}  ${item.uname || ''}`}
                    description={item.text}
                  />
                  <Button
                    size="small"
                    aria-label="禁言"
                    onClick={() => {
                      setPicked({ row: item, around: aroundDanmu(rows, index) })
                    }}
                  >
                    禁言
                  </Button>
                </div>
              </List.Item>
            )}
          />
        )}
      </div>
      <Modal
        open={picked !== null}
        title="禁言"
        onCancel={() => {
          if (!banning) setPicked(null)
        }}
        footer={<BanDurationButton disabled={banning || saving} onPick={(hours) => void ban(hours)} />}
      >
        {picked ? (
          <Space direction="vertical" size={8} style={{ width: '100%' }}>
            <Typography.Text>UID：{picked.row.uid}</Typography.Text>
            <Typography.Text>用户名：{picked.row.uname || '（没有用户名）'}</Typography.Text>
            {typeof medal === 'number' && medal > 0 ? <Typography.Text>粉丝牌等级：{medal}</Typography.Text> : null}
            <Typography.Text type="secondary">该用户前后弹幕</Typography.Text>
            <div className="danmu-context">
              <List
                dataSource={picked.around}
                rowKey={(item) => `${item.current ? 'current' : 'near'}-${item.row.uid}-${item.row.ts}-${item.row.text}`}
                renderItem={(item) => (
                  <List.Item>
                    <List.Item.Meta
                      title={`${item.current ? '当前 · ' : ''}${messageDate(item.row.ts).toLocaleTimeString()}  ${item.row.uid}  ${item.row.uname || ''}`}
                      description={item.row.text}
                    />
                  </List.Item>
                )}
              />
            </div>
          </Space>
        ) : null}
      </Modal>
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
          void postAlertPolicy(props.instanceId, current.msgIds, current.section, current.line).then((ok) => {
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
    </section>
  )
}
