import { DownloadOutlined, UploadOutlined } from '@ant-design/icons'
import { useDraggable } from '@dnd-kit/core'
import { Button, Tooltip } from 'antd'
import { useRef, useState } from 'react'
import type { ChangeEvent, PointerEvent as ReactPointerEvent } from 'react'
import { CARD_CATALOG } from '../cards.ts'

export function LayoutPalette(props: {
  onAddColumn: () => void
  onSave: () => void
  onCancel: () => void
  onExport: () => void
  onImport: (text: string) => void
}) {
  const fileRef = useRef<HTMLInputElement>(null)
  const [frame, setFrame] = useState(() => ({
    left: 16,
    top: 64,
    width: 280,
    height: 420,
  }))
  const frameRef = useRef(frame)
  frameRef.current = frame

  return (
    <div className="layout-palette" style={{ left: frame.left, top: frame.top, width: frame.width, height: frame.height }}>
      <div
        className="layout-palette-head"
        onPointerDown={(event) => {
          dragFrame(event, frameRef.current, (left, top) => {
            setFrame((current) => ({ ...current, left, top }))
          })
        }}
      >
        <span>可用卡片</span>
        <span
          className="layout-palette-tools"
          onPointerDown={(event) => {
            event.stopPropagation()
          }}
        >
          <Tooltip title="导出当前布局">
            <Button aria-label="导出当前布局" type="text" icon={<DownloadOutlined />} onClick={props.onExport} />
          </Tooltip>
          <Tooltip title="导入布局">
            <Button
              aria-label="导入布局"
              type="text"
              icon={<UploadOutlined />}
              onClick={() => {
                fileRef.current?.click()
              }}
            />
          </Tooltip>
          <input
            ref={fileRef}
            type="file"
            accept="application/json,.json"
            hidden
            aria-label="选择布局文件"
            onChange={(event) => {
              void readLayoutFile(event, props.onImport)
            }}
          />
        </span>
      </div>
      <div className="layout-palette-list">
        {CARD_CATALOG.map((card) => (
          <PaletteCard key={card.type} type={card.type} title={card.title} />
        ))}
      </div>
      <div className="layout-palette-foot">
        <Button onClick={props.onAddColumn}>添加列</Button>
        <span className="layout-palette-spacer" />
        <Button onClick={props.onCancel}>取消</Button>
        <Button type="primary" onClick={props.onSave}>
          保存
        </Button>
      </div>
      <div
        className="layout-palette-resize"
        onPointerDown={(event) => {
          event.stopPropagation()
          const origin = frameRef.current
          trackPointer(event, (dx, dy) => {
            setFrame((current) => ({
              ...current,
              width: clamp(origin.width + dx, 220, Math.max(220, window.innerWidth - origin.left)),
              height: clamp(origin.height + dy, 240, Math.max(240, window.innerHeight - origin.top)),
            }))
          })
        }}
      />
    </div>
  )
}

function readLayoutFile(event: ChangeEvent<HTMLInputElement>, onImport: (text: string) => void) {
  const file = event.target.files?.[0]
  event.target.value = ''
  if (!file) return Promise.resolve()
  return file.text().then(onImport)
}

function PaletteCard(props: { type: string; title: string }) {
  const draggable = useDraggable({
    id: `palette:${props.type}`,
    data: { type: 'palette', componentType: props.type, title: props.title },
  })
  return (
    <div
      ref={draggable.setNodeRef}
      className="palette-card"
      style={{ opacity: draggable.isDragging ? 0.45 : 1 }}
      {...draggable.listeners}
      {...draggable.attributes}
    >
      {props.title}
    </div>
  )
}

function dragFrame(
  event: ReactPointerEvent<HTMLElement>,
  origin: { left: number; top: number },
  apply: (left: number, top: number) => void,
) {
  trackPointer(event, (dx, dy) => {
    apply(
      clamp(origin.left + dx, 0, Math.max(0, window.innerWidth - 120)),
      clamp(origin.top + dy, 0, Math.max(0, window.innerHeight - 48)),
    )
  })
}

function trackPointer(event: ReactPointerEvent<HTMLElement>, onMove: (dx: number, dy: number) => void) {
  const startX = event.clientX
  const startY = event.clientY
  const target = event.currentTarget
  target.setPointerCapture(event.pointerId)
  const move = (ev: PointerEvent) => {
    onMove(ev.clientX - startX, ev.clientY - startY)
  }
  const up = () => {
    target.removeEventListener('pointermove', move)
    target.removeEventListener('pointerup', up)
  }
  target.addEventListener('pointermove', move)
  target.addEventListener('pointerup', up)
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}
