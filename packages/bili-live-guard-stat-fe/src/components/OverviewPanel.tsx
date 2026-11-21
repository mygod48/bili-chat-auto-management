import { InfoCircleOutlined } from '@ant-design/icons'
import { Button, Card, Col, Row, Statistic, Switch, Tooltip } from 'antd'
import { useEffect, useState } from 'react'
import { liveLabel, plainId, reconnectWaitSeconds } from '../format.ts'
import { formatAverageCacheHit, formatCacheHitRate, formatHourlySpend, formatTokenRate, formatTotalSpend } from '../spot-cost.ts'
import type { Overview } from '../types.ts'

function SpendHint() {
  return (
    <Tooltip title="仅供参考，以实际账单为准">
      <InfoCircleOutlined className="run-spend-info" />
    </Tooltip>
  )
}

export function OverviewPanel(props: {
  overview: Overview
  rateText: string
  busy: string
  onAction: (action: string) => Promise<boolean>
}) {
  const { overview, rateText, busy, onAction } = props
  const [wanted, setWanted] = useState<boolean | null>(null)
  const [nowMs, setNowMs] = useState(() => Date.now())
  const [hideRetry, setHideRetry] = useState(false)
  const connectBusy = busy === 'connect-danmu' || busy === 'disconnect-danmu'
  const connectOn = wanted ?? overview.danmuEnabled
  const waiting = overview.collector === 'waiting' && overview.danmuEnabled
  const seconds = waiting ? reconnectWaitSeconds(overview.reconnectAt, nowMs) : null
  const showRetry = waiting && seconds !== null && !hideRetry
  const now = Date.now()

  useEffect(() => {
    if (wanted !== null && overview.danmuEnabled === wanted) setWanted(null)
  }, [overview.danmuEnabled, wanted])
  useEffect(() => {
    if (!waiting) setHideRetry(false)
  }, [waiting])
  useEffect(() => {
    if (!showRetry) return
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [showRetry])
  return (
    <section className="pane" aria-label="总览">
      <Row className="overview-grid" gutter={[12, 12]}>
        <Col span={8}>
          <Card size="small">
            <Statistic title="弹幕采集器" value={overview.collectorLabel || '未连接'} />
            {showRetry ? <div className="collector-wait">{seconds}秒之后重新连接</div> : null}
            <div className="collector-switch">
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
              {showRetry ? (
                <Button
                  size="small"
                  type="primary"
                  aria-label="重新连接"
                  onClick={() => {
                    setHideRetry(true)
                    void onAction('reconnect-danmu').then((ok) => {
                      if (!ok) setHideRetry(false)
                    })
                  }}
                >
                  重新连接
                </Button>
              ) : null}
            </div>
          </Card>
        </Col>
        <Col span={8}>
          <Card size="small">
            <Statistic title="DS API" value={overview.apiConnected ? '已连接' : '未连接'} />
            <div className="api-model" title={overview.model?.trim() || undefined}>
              {overview.model?.trim() || '—'}
            </div>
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
            {overview.autoBanEnabled && overview.banPermission === 'denied' ? (
              <div className="ban-permission">
                <span className="ban-permission-miss">无权限</span>
                <Button
                  className="ban-permission-retry"
                  type="link"
                  size="small"
                  aria-label="重新检测"
                  loading={busy === 'recheck-ban-permission'}
                  onClick={() => {
                    void onAction('recheck-ban-permission')
                  }}
                >
                  重新检测
                </Button>
              </div>
            ) : null}
          </Card>
        </Col>
        <Col span={8} className="anchor-uid-col">
          <Card size="small" className="anchor-uid-card">
            <div className="anchor-uid-value" title={plainId(overview.anchorUid)}>
              <Statistic title="主播 UID" value={plainId(overview.anchorUid)} groupSeparator="" />
            </div>
          </Card>
        </Col>
        <Col span={8}>
          <Card size="small">
            <Statistic title="开播状态" value={liveLabel(overview.liveState)} />
          </Card>
        </Col>
        <Col span={8}>
          <Card size="small">
            <Statistic title="每分钟弹幕" value={rateText} />
          </Card>
        </Col>
        <Col span={24}>
          <Card size="small">
            <div className="run-spend-title">本次运行消耗</div>
            <div className="run-spend-body">
              <div className="run-spend-rate">
                <span className="run-spend-value">{formatTokenRate(overview.runTokens || 0, overview.runStartedAt || 0, now)}</span>
                <span className="run-spend-unit">tokens/min</span>
              </div>
              <div className="run-spend-side">
                <span className="run-spend-line">
                  <span>命中率</span>
                  <span>{formatCacheHitRate(overview.runCacheHitTokens || 0, overview.runPromptTokens || 0)}</span>
                </span>
                <span className="run-spend-line">
                  <span>平均命中</span>
                  <span>{formatAverageCacheHit(overview.runCacheHitTokens || 0, overview.runCalls || 0)}</span>
                </span>
              </div>
              <div className="run-spend-side">
                <span className="run-spend-line">
                  <span>每小时</span>
                  <SpendHint />
                  <span>{formatHourlySpend(overview.runCostCny || 0, overview.runStartedAt || 0, now)}</span>
                </span>
                <span className="run-spend-line">
                  <span>总消耗</span>
                  <SpendHint />
                  <span>{formatTotalSpend(overview.runCostCny || 0)}</span>
                </span>
              </div>
            </div>
          </Card>
        </Col>
      </Row>
    </section>
  )
}
