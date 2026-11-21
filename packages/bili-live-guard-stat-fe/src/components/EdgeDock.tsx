import { Button, Tooltip } from 'antd'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { clampEdgeTop, EDGE_GAP_PX, edgePeekTransform, nearerSide, type EdgeSide } from '../edge-dock.ts'

const STORAGE_KEY = 'bili-live-guard-stat-fe.edge-docks'

interface Dock {
  side: EdgeSide
  top: number
}

export interface EdgeDockItem {
  key: string
  label: string
  icon: ReactNode
  type?: 'default' | 'primary'
  onClick: () => void
}

function readDock(id: string, fallback: Dock): Dock {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    const parsed = raw ? (JSON.parse(raw) as Record<string, Partial<Dock>>) : {}
    const item = parsed[id]
    if (!item || (item.side !== 'left' && item.side !== 'right') || typeof item.top !== 'number') return fallback
    return { side: item.side, top: clampEdgeTop(item.top, 32, window.innerHeight) }
  } catch {
    return fallback
  }
}

function writeDock(id: string, dock: Dock) {
  let parsed: Record<string, Dock> = {}
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (raw) parsed = JSON.parse(raw) as Record<string, Dock>
  } catch {
    parsed = {}
  }
  parsed[id] = dock
  localStorage.setItem(STORAGE_KEY, JSON.stringify(parsed))
}

export function EdgeDock(props: { storageId: string; defaultTop: number; items: EdgeDockItem[] }) {
  const barRef = useRef<HTMLDivElement>(null)
  const drag = useRef<{ x: number; y: number; left: number; top: number; moved: boolean } | null>(null)
  const ignoreClick = useRef(false)
  const [open, setOpen] = useState(false)
  const [dock, setDock] = useState<Dock>(() => readDock(props.storageId, { side: 'right', top: props.defaultTop }))
  const [dragPos, setDragPos] = useState<{ left: number; top: number } | null>(null)
  const expanded = open || dragPos !== null

  function barHeight(): number {
    return barRef.current?.offsetHeight ?? 32
  }

  useEffect(() => {
    function fit() {
      const top = clampEdgeTop(dock.top, barHeight(), window.innerHeight)
      if (top !== dock.top) setDock((current) => ({ ...current, top }))
    }
    fit()
    window.addEventListener('resize', fit)
    return () => window.removeEventListener('resize', fit)
  }, [dock.top])

  return (
    <div
      ref={barRef}
      className={`edge-dock ${dock.side === 'left' ? 'is-left' : 'is-right'}${dragPos ? ' is-dragging' : ''}`}
      style={
        dragPos
          ? { left: dragPos.left, top: dragPos.top, right: 'auto', gap: EDGE_GAP_PX, transform: 'translateX(0)', zIndex: 30 }
          : {
              top: dock.top,
              gap: EDGE_GAP_PX,
              transform: expanded ? 'translateX(0)' : edgePeekTransform(dock.side),
              zIndex: 30,
            }
      }
      onMouseEnter={() => {
        setOpen(true)
      }}
      onMouseLeave={() => {
        setOpen(false)
      }}
      onFocusCapture={() => {
        setOpen(true)
      }}
      onBlurCapture={(event) => {
        const next = event.relatedTarget
        if (next instanceof Node && event.currentTarget.contains(next)) return
        setOpen(false)
      }}
      onPointerDown={(event) => {
        const node = barRef.current
        if (!node || event.button !== 0) return
        drag.current = { x: event.clientX, y: event.clientY, left: node.offsetLeft, top: node.offsetTop, moved: false }
        const move = (ev: PointerEvent) => {
          const current = drag.current
          const bar = barRef.current
          if (!current || !bar) return
          const dx = ev.clientX - current.x
          const dy = ev.clientY - current.y
          if (Math.abs(dx) + Math.abs(dy) > 4) current.moved = true
          if (!current.moved) return
          const width = bar.offsetWidth
          const left = Math.max(0, Math.min(window.innerWidth - width, current.left + dx))
          const top = clampEdgeTop(current.top + dy, bar.offsetHeight, window.innerHeight)
          setDragPos({ left, top })
        }
        const up = () => {
          window.removeEventListener('pointermove', move)
          window.removeEventListener('pointerup', up)
          const current = drag.current
          const bar = barRef.current
          drag.current = null
          if (!current || !bar || !current.moved) {
            setDragPos(null)
            return
          }
          ignoreClick.current = true
          const side = nearerSide(bar.offsetLeft + bar.offsetWidth / 2, window.innerWidth)
          const next = { side, top: clampEdgeTop(bar.offsetTop, bar.offsetHeight, window.innerHeight) }
          setDragPos(null)
          setDock(next)
          writeDock(props.storageId, next)
        }
        window.addEventListener('pointermove', move)
        window.addEventListener('pointerup', up)
      }}
    >
      {props.items.map((item) => (
        <Tooltip key={item.key} title={item.label} placement="bottom">
          <Button
            aria-label={item.label}
            type={item.type ?? 'default'}
            icon={item.icon}
            onClick={() => {
              if (ignoreClick.current) {
                ignoreClick.current = false
                return
              }
              item.onClick()
            }}
          />
        </Tooltip>
      ))}
    </div>
  )
}
