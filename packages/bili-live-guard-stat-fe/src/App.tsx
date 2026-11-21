import { WarningFilled } from '@ant-design/icons'
import { Alert, Layout, Menu } from 'antd'
import { useEffect, useState } from 'react'
import { fetchInstances, postAlertAct, postAlertPolicy, postRuntime } from './api.ts'
import { AdminDrawer } from './components/AdminDrawer.tsx'
import { LayoutBoard } from './components/LayoutBoard.tsx'
import { SpotCheckDrawer } from './components/SpotCheckDrawer.tsx'
import { roomTabLabel, tabNeedsWarning } from './format.ts'
import { useStats } from './hooks/useStats.ts'
import type { RoomTab } from './types.ts'

const { Header, Content } = Layout

export function App() {
  const [rooms, setRooms] = useState<RoomTab[]>([])
  const [selected, setSelected] = useState('')
  const [seen, setSeen] = useState<Record<string, number>>({})
  const [boardError, setBoardError] = useState('')

  useEffect(() => {
    let alive = true
    async function pull() {
      try {
        const next = await fetchInstances()
        if (!alive) return
        setRooms(next)
        setBoardError('')
        setSeen((current) => {
          const merged = { ...current }
          for (const room of next) {
            if (merged[room.id] === undefined) merged[room.id] = room.attentionId
          }
          return merged
        })
        setSelected((current) => {
          if (current && next.some((room) => room.id === current)) return current
          return next[0]?.id ?? ''
        })
      } catch {
        if (alive) setBoardError('监控实例没有读到')
      }
    }
    void pull()
    const timer = window.setInterval(() => {
      void pull()
    }, 1000)
    return () => {
      alive = false
      window.clearInterval(timer)
    }
  }, [])

  useEffect(() => {
    const room = rooms.find((item) => item.id === selected)
    if (!room) return
    setSeen((current) => (current[room.id] === room.attentionId ? current : { ...current, [room.id]: room.attentionId }))
  }, [rooms, selected])

  return (
    <Layout className="room-layout">
      <Header>
        <Menu
          mode="horizontal"
          selectedKeys={selected ? [selected] : []}
          disabledOverflow
          onClick={({ key }) => {
            setSelected(key)
          }}
          items={rooms.map((room) => ({
            key: room.id,
            label: (
              <span>
                {tabNeedsWarning(room.id === selected, room.attentionId, seen[room.id] ?? room.attentionId) ? (
                  <WarningFilled style={{ color: '#fadb14', marginRight: 6 }} />
                ) : null}
                {roomTabLabel(room.presetName, room.anchorName, room.roomId)}
              </span>
            ),
          }))}
        />
      </Header>
      <Content>
        {boardError ? <Alert type="error" banner message={boardError} /> : null}
        {selected ? <RoomPane key={selected} instanceId={selected} /> : <section className="pane">还没有监控实例</section>}
      </Content>
    </Layout>
  )
}

function RoomPane(props: { instanceId: string }) {
  const { instanceId } = props
  const { payload, error, rateText, reload } = useStats(instanceId)
  const [busy, setBusy] = useState('')
  const [adminOpen, setAdminOpen] = useState(false)
  const [spotOpen, setSpotOpen] = useState(false)
  const overview = payload?.overview

  async function runAction(action: string): Promise<boolean> {
    if (busy !== '') return false
    setBusy(action)
    try {
      await postRuntime(action, instanceId)
      await reload()
      return true
    } catch {
      return false
    } finally {
      setBusy('')
    }
  }

  return (
    <div className="board-shell">
      {error ? <Alert type="error" banner message={error} /> : null}
      <div className="board">
        <LayoutBoard
          onAdmin={() => {
            setAdminOpen((open) => !open)
          }}
          onSpot={() => {
            setSpotOpen(true)
          }}
          ctx={{
            overview,
            rateText,
            busy,
            onAction: runAction,
            onAlertAct: (msgIds, op, hours, draft) => postAlertAct(instanceId, msgIds, op, hours, draft),
            onAlertPolicy: (msgIds, section, line) => postAlertPolicy(instanceId, msgIds, section, line),
            sessionBans: payload?.bansSession ?? [],
            roomBanTick: overview?.roomBanTick ?? 0,
            roomBanComplete: overview?.roomBanComplete ?? false,
            recentDanmu: payload?.recentDanmu ?? [],
            alerts: payload?.alertDanmu ?? [],
            handled: payload?.handledDanmu ?? [],
            instanceId,
          }}
        />
      </div>
      <AdminDrawer
        open={adminOpen}
        logs={payload?.logs ?? []}
        busy={busy}
        onBusy={setBusy}
        instanceId={instanceId}
        onClose={() => {
          setAdminOpen(false)
        }}
        onDone={reload}
      />
      <SpotCheckDrawer
        open={spotOpen}
        instanceId={instanceId}
        recent={payload?.recentDanmu ?? []}
        policy={payload?.config?.ban_policy ?? ''}
        onClose={() => {
          setSpotOpen(false)
        }}
      />
    </div>
  )
}
