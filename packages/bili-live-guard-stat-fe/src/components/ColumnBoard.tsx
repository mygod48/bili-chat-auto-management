import { Splitter } from 'antd'
import { useState } from 'react'
import type { ReactNode } from 'react'

const STORAGE_KEY = 'bili-live-guard-stat-fe.board'

export interface BoardCard {
  id: string
  node: ReactNode
}

export interface BoardColumn {
  id: string
  cards: BoardCard[]
}

interface StoredLayout {
  columns: Record<string, string>
  cards: Record<string, string>
}

function readLayout(): StoredLayout | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as StoredLayout
    if (typeof parsed.columns !== 'object' || parsed.columns === null) return null
    if (typeof parsed.cards !== 'object' || parsed.cards === null) return null
    return parsed
  } catch {
    return null
  }
}

function percentSizes(ids: string[], sizes: number[]): Record<string, string> {
  const total = sizes.reduce((sum, size) => sum + size, 0)
  if (total <= 0) return {}
  return Object.fromEntries(ids.map((id, index) => [id, `${(sizes[index] / total) * 100}%`]))
}

export function ColumnBoard(props: { columns: BoardColumn[] }) {
  const [layout, setLayout] = useState<StoredLayout | null>(readLayout)

  function save(next: StoredLayout) {
    setLayout(next)
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
  }

  return (
    <Splitter className="board-splitter" onResizeEnd={(sizes) => {
      save({
        columns: { ...(layout?.columns ?? {}), ...percentSizes(props.columns.map((column) => column.id), sizes) },
        cards: layout?.cards ?? {},
      })
    }}>
      {props.columns.map((column) => (
        <Splitter.Panel key={column.id} min={160} size={layout?.columns[column.id]}>
          <Splitter
            layout="vertical"
            className="board-splitter"
            onResizeEnd={(sizes) => {
              save({
                columns: layout?.columns ?? {},
                cards: { ...(layout?.cards ?? {}), ...percentSizes(column.cards.map((card) => card.id), sizes) },
              })
            }}
          >
            {column.cards.map((card) => (
              <Splitter.Panel key={card.id} min={120} size={layout?.cards[card.id]}>
                {card.node}
              </Splitter.Panel>
            ))}
          </Splitter>
        </Splitter.Panel>
      ))}
    </Splitter>
  )
}
