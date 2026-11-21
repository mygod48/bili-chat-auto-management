import { Alert, Button, Drawer, InputNumber, Space, Table, Typography } from 'antd'
import { useMemo, useState } from 'react'
import { postSpotCheck } from '../api.ts'
import { estimateSpotCheck, estimateText, spentText, verdictLabel } from '../spot-cost.ts'
import type { DanmuRow, SpotCheckResponse, SpotRow } from '../types.ts'

function verdictTone(verdict: string): 'success' | 'warning' | 'danger' | 'secondary' {
  if (verdict === 'APPROVED') return 'success'
  if (verdict === 'FLAGGED') return 'warning'
  if (verdict === 'BANNED') return 'danger'
  return 'secondary'
}

export function SpotCheckDrawer(props: {
  open: boolean
  instanceId: string
  recent: DanmuRow[]
  policy: string
  onClose: () => void
}) {
  const { open, instanceId, recent, policy, onClose } = props
  const [count, setCount] = useState(20)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [result, setResult] = useState<SpotCheckResponse | null>(null)
  const estimate = useMemo(
    () => estimateSpotCheck({ rows: recent, count, policy }),
    [recent, count, policy],
  )

  async function run() {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      const body = await postSpotCheck(instanceId, count)
      setResult(body)
      if (!body.ok) setError(body.message || '检查没有完成')
    } catch {
      setError('检查没有送到服务端')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Drawer title="弹幕抽检" open={open} onClose={onClose} width="80%" placement="right" destroyOnClose={false}>
      <Space direction="vertical" size={16} style={{ width: '100%' }}>
        <Alert
          type="warning"
          showIcon
          message="这次抽检可能花费较多 token"
          description="模型会阅读最近的弹幕，并逐条给出通过、警告或封禁原因。条数越多，输入和输出都更长。下面的金额按当前运行时里的弹幕估算，正式价格以本次返回的用量为准。抽检生成判断结果，不写入禁言记录。"
        />
        <Typography.Paragraph style={{ marginBottom: 0 }}>{estimateText(estimate)}</Typography.Paragraph>
        <form
          onSubmit={(event) => {
            event.preventDefault()
            void run()
          }}
        >
          <Space wrap>
            <InputNumber
              aria-label="抽检条数"
              min={1}
              max={100}
              step={1}
              precision={0}
              value={count}
              onChange={(value) => {
                const next = typeof value === 'number' && Number.isFinite(value) ? Math.min(100, Math.max(1, Math.round(value))) : 1
                setCount(next)
              }}
            />
            <Button type="primary" htmlType="submit" autoInsertSpace={false} loading={busy} disabled={estimate.sampled === 0}>
              检查
            </Button>
            <Typography.Text type="secondary">填写 1 到 100，从最近的弹幕里取。</Typography.Text>
          </Space>
        </form>
        {error ? <Alert type="error" showIcon message={error} /> : null}
        {result?.ok && result.usage && result.costCny !== null ? (
          <Alert type="success" showIcon message="本次请求开销" description={spentText(result.usage, result.costCny, result.peak)} />
        ) : null}
        {result?.ok && !result.usage ? (
          <Alert type="info" showIcon message="本次请求开销" description="模型已返回，但这次响应里没有 token 用量，无法计算金额。" />
        ) : null}
        <Table<SpotRow>
          size="small"
          pagination={false}
          dataSource={result?.rows ?? []}
          rowKey={(_, index) => String(index)}
          locale={{ emptyText: '还没有抽检结果' }}
          columns={[
            {
              title: '用户',
              width: 180,
              render: (_, row) => (
                <div className="spot-stack">
                  <span>{row.uid}</span>
                  <span className="spot-stack-sub">{row.uname || '（无用户名）'}</span>
                </div>
              ),
            },
            {
              title: '弹幕原文',
              dataIndex: 'text',
              render: (text: string) => <div className="spot-stack">{text}</div>,
            },
            {
              title: '处理结果',
              width: 280,
              render: (_, row) => (
                <div className="spot-stack">
                  <Typography.Text type={verdictTone(row.verdict)}>{verdictLabel(row.verdict)}</Typography.Text>
                  <span className="spot-stack-sub">{row.reason}</span>
                </div>
              ),
            },
          ]}
        />
      </Space>
    </Drawer>
  )
}
