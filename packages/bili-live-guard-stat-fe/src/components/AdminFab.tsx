import { Button } from 'antd'
import { useRef, useState } from 'react'

export function AdminFab(props: { onToggle: () => void }) {
  const [side, setSide] = useState<'left' | 'right'>('right')
  const [top, setTop] = useState('40%')
  const drag = useRef<{ x: number; y: number; left: number; top: number; moved: boolean } | null>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)

  return (
    <Button
      ref={buttonRef}
      className="admin-fab"
      style={{
        top,
        left: side === 'left' ? 0 : 'auto',
        right: side === 'right' ? 0 : 'auto',
        borderRadius: side === 'left' ? '0 8px 8px 0' : '8px 0 0 8px',
      }}
      onPointerDown={(event) => {
        const node = buttonRef.current
        if (!node) return
        drag.current = {
          x: event.clientX,
          y: event.clientY,
          left: node.offsetLeft,
          top: node.offsetTop,
          moved: false,
        }
        node.setPointerCapture(event.pointerId)
      }}
      onPointerMove={(event) => {
        const current = drag.current
        const node = buttonRef.current
        if (!current || !node) return
        const dx = event.clientX - current.x
        const dy = event.clientY - current.y
        if (Math.abs(dx) + Math.abs(dy) > 4) current.moved = true
        node.style.right = 'auto'
        node.style.left = `${Math.max(0, current.left + dx)}px`
        node.style.top = `${Math.min(window.innerHeight - node.offsetHeight, Math.max(0, current.top + dy))}px`
      }}
      onPointerUp={() => {
        const current = drag.current
        const node = buttonRef.current
        drag.current = null
        if (!current || !node) return
        if (!current.moved) {
          props.onToggle()
          return
        }
        const mid = node.offsetLeft + node.offsetWidth / 2
        const toLeft = mid < window.innerWidth / 2
        setSide(toLeft ? 'left' : 'right')
        setTop(node.style.top || '40%')
      }}
    >
      管理员界面
    </Button>
  )
}
