import { Alert } from 'antd'
import { useState } from 'react'
import { postRuntime } from './api.ts'
import { AdminDrawer } from './components/AdminDrawer.tsx'
import { AdminFab } from './components/AdminFab.tsx'
import { BanPanel } from './components/BanPanel.tsx'
import { CARD_ALERTS, CARD_BANS, CARD_DANMU, CARD_OVERVIEW, COLUMN_LIVE, COLUMN_STATUS } from './cards.ts'
import { ColumnBoard, type BoardColumn } from './components/ColumnBoard.tsx'
import { DanmuPanel } from './components/DanmuPanel.tsx'
import { OpsPanel } from './components/OpsPanel.tsx'
import { OverviewPanel } from './components/OverviewPanel.tsx'
import { useStats } from './hooks/useStats.ts'

export function App() {
  const { payload, error, rateText, reload } = useStats()
  const [busy, setBusy] = useState('')
  const [adminOpen, setAdminOpen] = useState(false)
  const overview = payload?.overview

  async function runAction(action: string): Promise<boolean> {
    if (busy !== '') return false
    setBusy(action)
    try {
      await postRuntime(action)
      await reload()
      return true
    } catch {
      return false
    } finally {
      setBusy('')
    }
  }

  const columns: BoardColumn[] = [
    {
      id: COLUMN_STATUS,
      cards: [
      {
        id: CARD_OVERVIEW,
        node: overview ? (
          <OverviewPanel overview={overview} rateText={rateText} busy={busy} onAction={runAction} />
        ) : (
          <section className="pane" aria-label="总览" />
        ),
      },
      {
        id: CARD_BANS,
        node: (
          <BanPanel
            sessionBans={payload?.bansSession ?? []}
            roomBanTick={overview?.roomBanTick ?? 0}
            roomBanComplete={overview?.roomBanComplete ?? false}
          />
        ),
      },
      ],
    },
    {
      id: COLUMN_LIVE,
      cards: [
      {
        id: CARD_DANMU,
        node: <DanmuPanel rows={payload?.recentDanmu ?? []} />,
      },
      {
        id: CARD_ALERTS,
        node: overview ? (
          <OpsPanel overview={overview} alerts={payload?.alertDanmu ?? []} busy={busy} onAction={runAction} />
        ) : (
          <section className="pane" aria-label="告警和控制" />
        ),
      },
      ],
    },
  ]

  return (
    <div className="board-shell">
      {error ? <Alert type="error" banner message={error} /> : null}
      <div className="board">
        <ColumnBoard columns={columns} />
      </div>
      <AdminFab
        onToggle={() => {
          setAdminOpen((open) => !open)
        }}
      />
      <AdminDrawer
        open={adminOpen}
        logs={payload?.logs ?? []}
        busy={busy}
        onBusy={setBusy}
        onClose={() => {
          setAdminOpen(false)
        }}
        onDone={reload}
      />
    </div>
  )
}
