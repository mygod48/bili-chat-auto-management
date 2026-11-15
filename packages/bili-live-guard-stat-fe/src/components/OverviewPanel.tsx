import { Card, Col, Row, Statistic, Switch } from 'antd'
import { useEffect, useState } from 'react'
import { liveLabel, plainId } from '../format.ts'
import type { Overview } from '../types.ts'

export function OverviewPanel(props: {
  overview: Overview
  rateText: string
  busy: string
  onAction: (action: string) => Promise<boolean>
}) {
  const { overview, rateText, busy, onAction } = props
  const [wanted, setWanted] = useState<boolean | null>(null)
  const connectBusy = busy === 'connect-danmu' || busy === 'disconnect-danmu'
  const connectOn = wanted ?? overview.danmuEnabled

  useEffect(() => {
    if (wanted !== null && overview.danmuEnabled === wanted) setWanted(null)
  }, [overview.danmuEnabled, wanted])
  return (
    <section className="pane" aria-label="总览">
      <Row gutter={[12, 12]}>
        <Col span={8}>
          <Card size="small">
            <Statistic title="弹幕采集器" value={overview.collectorLabel || '未连接'} />
            <Switch
              checked={connectOn}
              disabled={connectBusy}
              loading={connectBusy}
              aria-label="持续连接弹幕"
              onChange={(checked) => {
                setWanted(checked)
                void onAction(checked ? 'connect-danmu' : 'disconnect-danmu').then((ok) => {
                  if (!ok) setWanted(null)
                })
              }}
            />
          </Card>
        </Col>
        <Col span={8}>
          <Card size="small">
            <Statistic title="DS API" value={overview.apiConnected ? '已连接' : '未连接'} />
          </Card>
        </Col>
        <Col span={8}>
          <Card size="small">
            <Statistic title="自动禁言" value={overview.autoBanEnabled ? '已开启' : '已关闭'} />
            <Switch
              checked={overview.autoBanEnabled}
              disabled={busy !== ''}
              aria-label="自动禁言"
              onChange={(checked) => {
                void onAction(checked ? 'enable-auto-ban' : 'disable-auto-ban')
              }}
            />
          </Card>
        </Col>
        <Col span={8}>
          <Card size="small">
            <Statistic title="主播 UID" value={plainId(overview.anchorUid)} groupSeparator="" />
          </Card>
        </Col>
        <Col span={8}>
          <Card size="small">
            <Statistic title="房间号" value={plainId(overview.roomId)} groupSeparator="" />
          </Card>
        </Col>
        <Col span={8}>
          <Card size="small">
            <Statistic title="开播状态" value={liveLabel(overview.liveState)} />
          </Card>
        </Col>
        <Col span={8}>
          <Card size="small">
            <Statistic title="本场禁言用户" value={overview.sessionBanCount || 0} />
          </Card>
        </Col>
        <Col span={8}>
          <Card size="small">
            <Statistic title="每分钟弹幕" value={rateText} />
          </Card>
        </Col>
      </Row>
    </section>
  )
}
