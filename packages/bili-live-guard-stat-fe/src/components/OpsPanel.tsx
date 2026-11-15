import { Alert, Button, Empty, List, Space, Typography } from 'antd'
import { messageDate } from '../format.ts'
import { useStickToBottom } from '../hooks/useStickToBottom.ts'
import type { AlertDanmu, Overview } from '../types.ts'

export function OpsPanel(props: {
  overview: Overview
  alerts: AlertDanmu[]
  busy: string
  onAction: (action: string) => Promise<boolean>
}) {
  const { overview, alerts, busy, onAction } = props
  const stick = useStickToBottom(alerts.map((item) => `${item.uid}-${item.ts}-${item.verdict}`).join('\n'))
  return (
    <section className="pane" aria-label="告警和控制">
      <div className="ops-split">
        <div className="pane-fill">
          <Typography.Title level={5}>待处理告警弹幕</Typography.Title>
          <div className="scroll-list" ref={stick.ref} onScroll={stick.onScroll}>
            {alerts.length === 0 ? (
              <Empty description="没有待处理告警" />
            ) : (
              <List
                dataSource={alerts}
                rowKey={(item) => `${item.uid}-${item.ts}-${item.verdict}-${item.text}`}
                renderItem={(item) => (
                  <List.Item>
                    <Space direction="vertical" size={4}>
                      <Typography.Text strong>
                        {item.verdict} / {item.confidence}
                      </Typography.Text>
                      <Typography.Text>{item.reason || '（没有原因）'}</Typography.Text>
                      <Typography.Text type="secondary">
                        {messageDate(item.ts).toLocaleString()} {item.uid} {item.uname || ''}
                      </Typography.Text>
                      <Typography.Paragraph style={{ margin: 0 }}>{item.text}</Typography.Paragraph>
                    </Space>
                  </List.Item>
                )}
              />
            )}
          </div>
        </div>
        <Space direction="vertical" size={12}>
          <Typography.Title level={5}>控制面板</Typography.Title>
          <Button
            block
            disabled={busy !== ''}
            onClick={() => {
              void onAction(overview.autoBanEnabled ? 'disable-auto-ban' : 'enable-auto-ban')
            }}
          >
            {overview.autoBanEnabled ? '关闭自动禁言' : '开启自动禁言'}
          </Button>
          {overview.phase === 'circuitOpen' ? <Alert type="warning" showIcon message="熔断已打开，不能开启自动禁言。" /> : null}
        </Space>
      </div>
    </section>
  )
}
