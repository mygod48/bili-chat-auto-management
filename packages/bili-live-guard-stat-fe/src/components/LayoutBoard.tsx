import { FileSearchOutlined, LayoutOutlined, SettingOutlined } from '@ant-design/icons'
import { ProCard } from '@ant-design/pro-card'
import { DndContext, DragOverlay, PointerSensor, useDroppable, useSensor, useSensors, type DragEndEvent, type DragStartEvent } from '@dnd-kit/core'
import { App, Button, Splitter } from 'antd'
import { useRef, useState } from 'react'
import { slotFirstCollision } from '../layout/collision.ts'
import {
  addCardSlot,
  addColumn,
  clearSlot,
  createLayoutId,
  defaultLayout,
  deleteColumn,
  deleteSlot,
  LAYOUT_STORAGE_KEY,
  parseLayout,
  placeCard,
  placeCardOnColumn,
  resizeColumnCards,
  resizeColumns,
  resizeSlotChildren,
  splitLeaf,
  splitterDrag,
  type LayoutColumn,
  type LayoutState,
} from '../layout/model.ts'
import { EdgeDock } from './EdgeDock.tsx'
import { LayoutPalette } from './LayoutPalette.tsx'
import { SlotView } from './SlotView.tsx'
import type { CardContext } from './CardViewport.tsx'

export function LayoutBoard(props: { ctx: CardContext; onAdmin: () => void; onSpot: () => void }) {
  const [layout, setLayout] = useState<LayoutState>(readStoredLayout)
  const [editing, setEditing] = useState(false)
  const [activeTitle, setActiveTitle] = useState('')
  const snapshot = useRef<LayoutState | null>(null)
  const editingRef = useRef(false)
  const layoutRef = useRef(layout)
  const columnDrag = useRef<number[] | null>(null)
  editingRef.current = editing
  layoutRef.current = layout
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }))
  const { message } = App.useApp()

  function commit(update: (current: LayoutState) => LayoutState, persist = !editingRef.current) {
    const next = update(layoutRef.current)
    layoutRef.current = next
    setLayout(next)
    if (persist) localStorage.setItem(LAYOUT_STORAGE_KEY, JSON.stringify(next))
  }

  function rememberDrag(sizes: number[], phase: 'move' | 'end', apply: (sizes: number[], persist: boolean) => void, latest: { current: number[] | null }) {
    if (phase === 'move') {
      const drag = splitterDrag(sizes, 'move', editingRef.current)
      latest.current = drag.sizes
      apply(drag.sizes, drag.persist)
      return
    }
    const held = latest.current
    if (!held) return
    const drag = splitterDrag(held, 'end', editingRef.current)
    apply(drag.sizes, drag.persist)
    latest.current = null
  }

  function openEditor() {
    if (editingRef.current) return
    snapshot.current = structuredClone(layoutRef.current)
    setEditing(true)
  }

  function save() {
    localStorage.setItem(LAYOUT_STORAGE_KEY, JSON.stringify(layoutRef.current))
    setEditing(false)
  }

  function cancel() {
    if (snapshot.current) setLayout(snapshot.current)
    setEditing(false)
  }

  return (
    <>
      <EdgeDock
        storageId="actions"
        defaultTop={8}
        items={[
          {
            key: 'layout',
            label: '布局',
            icon: <LayoutOutlined />,
            type: editing ? 'primary' : 'default',
            onClick: openEditor,
          },
          {
            key: 'admin',
            label: '管理员界面',
            icon: <SettingOutlined />,
            onClick: props.onAdmin,
          },
          {
            key: 'spot',
            label: '弹幕抽检',
            icon: <FileSearchOutlined />,
            onClick: props.onSpot,
          },
        ]}
      />
      <DndContext
        sensors={sensors}
        collisionDetection={slotFirstCollision}
        onDragStart={(event) => {
          setActiveTitle(readTitle(event))
        }}
        onDragCancel={() => {
          setActiveTitle('')
        }}
        onDragEnd={(event) => {
          setActiveTitle('')
          const componentType = readComponentType(event)
          const target = readDrop(event)
          if (!componentType || !target) return
          if (target.type === 'slot' && target.slotId) commit((current) => placeCard(current, target.slotId as string, componentType))
          if (target.type === 'column' && target.columnId) {
            commit((current) => placeCardOnColumn(current, target.columnId as string, componentType, createLayoutId))
          }
        }}
      >
        <Splitter
          className="board-splitter"
          onResize={(sizes) => {
            rememberDrag(sizes, 'move', (next, persist) => {
              commit((current) => resizeColumns(current, next), persist)
            }, columnDrag)
          }}
          onResizeEnd={() => {
            rememberDrag([], 'end', (next, persist) => {
              commit((current) => resizeColumns(current, next), persist)
            }, columnDrag)
          }}
        >
          {layout.columns.map((column) => (
            <Splitter.Panel key={column.id} min={160} size={column.size}>
              <ColumnPane
                column={column}
                columnCount={layout.columns.length}
                editing={editing}
                ctx={props.ctx}
                onAddSlot={(columnId) => {
                  commit((current) => addCardSlot(current, columnId, createLayoutId))
                }}
                onDeleteColumn={(columnId) => {
                  commit((current) => deleteColumn(current, columnId))
                }}
                onResizeCards={(columnId, sizes, persist) => {
                  commit((current) => resizeColumnCards(current, columnId, sizes), persist)
                }}
                onClear={(id) => {
                  commit((current) => clearSlot(current, id))
                }}
                onDelete={(id) => {
                  commit((current) => deleteSlot(current, id))
                }}
                onSplit={(id) => {
                  commit((current) => splitLeaf(current, id, createLayoutId))
                }}
                onResizeChildren={(id, sizes, persist) => {
                  commit((current) => resizeSlotChildren(current, id, sizes), persist)
                }}
              />
            </Splitter.Panel>
          ))}
        </Splitter>
        {editing ? (
          <LayoutPalette
            onAddColumn={() => {
              commit((current) => addColumn(current, createLayoutId))
            }}
            onSave={save}
            onCancel={cancel}
            onExport={() => {
              downloadLayout(layoutRef.current)
            }}
            onImport={(text) => {
              const parsed = parseLayout(text)
              if (!parsed) {
                message.error('布局文件读不了')
                return
              }
              layoutRef.current = parsed
              setLayout(parsed)
            }}
          />
        ) : null}
        <DragOverlay>{activeTitle ? <div className="palette-card">{activeTitle}</div> : null}</DragOverlay>
      </DndContext>
    </>
  )
}

function ColumnPane(props: {
  column: LayoutColumn
  columnCount: number
  editing: boolean
  ctx: CardContext
  onAddSlot: (columnId: string) => void
  onDeleteColumn: (columnId: string) => void
  onResizeCards: (columnId: string, sizes: number[], persist: boolean) => void
  onClear: (id: string) => void
  onDelete: (id: string) => void
  onSplit: (id: string) => void
  onResizeChildren: (id: string, sizes: number[], persist: boolean) => void
}) {
  const { column, editing } = props
  const cardDrag = useRef<number[] | null>(null)
  const droppable = useDroppable({
    id: `column:${column.id}`,
    disabled: !editing,
    data: { type: 'column', columnId: column.id },
  })
  return (
    <ProCard
      ghost
      direction="column"
      className="layout-column-card"
      style={{ height: '100%' }}
      bodyStyle={{ height: '100%', padding: 0 }}
    >
      <div
        ref={droppable.setNodeRef}
        className={editing && droppable.isOver && column.cards.length === 0 ? 'layout-column is-over' : 'layout-column'}
      >
        {editing ? (
          <div className="column-toolbar">
            <Button
              size="small"
              onClick={() => {
                props.onAddSlot(column.id)
              }}
            >
              添加槽位
            </Button>
            <Button
              size="small"
              disabled={props.columnCount < 2}
              onClick={() => {
                props.onDeleteColumn(column.id)
              }}
            >
              删除列
            </Button>
          </div>
        ) : null}
        <div className="layout-column-body">
          {column.cards.length === 0 ? (
            <section className="pane column-empty">空列</section>
          ) : (
            <Splitter
              layout="vertical"
              className="board-splitter"
              onResize={(sizes) => {
                const drag = splitterDrag(sizes, 'move', editing)
                cardDrag.current = drag.sizes
                props.onResizeCards(column.id, drag.sizes, drag.persist)
              }}
              onResizeEnd={() => {
                const held = cardDrag.current
                if (!held) return
                const drag = splitterDrag(held, 'end', editing)
                cardDrag.current = null
                props.onResizeCards(column.id, drag.sizes, drag.persist)
              }}
            >
              {column.cards.map((card) => (
                <Splitter.Panel key={card.id} min={120} size={card.size}>
                  <SlotView
                    slot={card}
                    depth={1}
                    inRow={false}
                    editing={editing}
                    ctx={props.ctx}
                    onClear={props.onClear}
                    onDelete={props.onDelete}
                    onSplit={props.onSplit}
                    onResizeChildren={props.onResizeChildren}
                  />
                </Splitter.Panel>
              ))}
            </Splitter>
          )}
        </div>
      </div>
    </ProCard>
  )
}

function downloadLayout(layout: LayoutState) {
  const blob = new Blob([JSON.stringify(layout, null, 2)], { type: 'application/json' })
  const link = document.createElement('a')
  const url = URL.createObjectURL(blob)
  link.href = url
  link.download = 'bili-live-guard-layout.json'
  link.click()
  URL.revokeObjectURL(url)
}

function readStoredLayout(): LayoutState {
  try {
    const raw = localStorage.getItem(LAYOUT_STORAGE_KEY)
    if (!raw) return defaultLayout()
    return parseLayout(raw) ?? defaultLayout()
  } catch {
    return defaultLayout()
  }
}

function readTitle(event: DragStartEvent): string {
  const title = event.active.data.current?.title
  return typeof title === 'string' ? title : ''
}

function readComponentType(event: DragEndEvent): string {
  const componentType = event.active.data.current?.componentType
  return typeof componentType === 'string' ? componentType : ''
}

function readDrop(event: DragEndEvent): { type: string; slotId?: string; columnId?: string } | null {
  const data = event.over?.data.current
  if (!data || typeof data.type !== 'string') return null
  return {
    type: data.type,
    slotId: typeof data.slotId === 'string' ? data.slotId : undefined,
    columnId: typeof data.columnId === 'string' ? data.columnId : undefined,
  }
}
