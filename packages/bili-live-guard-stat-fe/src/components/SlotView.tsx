import { ClearOutlined, DeleteOutlined, SplitCellsOutlined } from '@ant-design/icons'
import { ProCard } from '@ant-design/pro-card'
import { useDroppable } from '@dnd-kit/core'
import { Button, Splitter, Tooltip } from 'antd'
import { useRef } from 'react'
import { isLeaf, MAX_SLOT_DEPTH, splitterDrag, type CardSlot } from '../layout/model.ts'
import { CardViewport, type CardContext } from './CardViewport.tsx'

export function SlotView(props: {
  slot: CardSlot
  depth: number
  inRow: boolean
  editing: boolean
  ctx: CardContext
  onClear: (id: string) => void
  onDelete: (id: string) => void
  onSplit: (id: string) => void
  onResizeChildren: (id: string, sizes: number[], persist: boolean) => void
}) {
  const { slot, depth, inRow, editing, ctx } = props
  const childDrag = useRef<number[] | null>(null)
  const leaf = isLeaf(slot)
  const droppable = useDroppable({
    id: slot.id,
    disabled: !editing || !leaf,
    data: { type: 'slot', slotId: slot.id },
  })
  const canSplit = inRow || depth < MAX_SLOT_DEPTH

  if (!leaf && slot.children) {
    return (
      <ProCard ghost className="layout-column-card" style={{ height: '100%' }} bodyStyle={{ height: '100%', padding: 0 }}>
        <Splitter
          className="board-splitter"
          onResize={(sizes) => {
            const drag = splitterDrag(sizes, 'move', editing)
            childDrag.current = drag.sizes
            props.onResizeChildren(slot.id, drag.sizes, drag.persist)
          }}
          onResizeEnd={() => {
            const held = childDrag.current
            if (!held) return
            const drag = splitterDrag(held, 'end', editing)
            childDrag.current = null
            props.onResizeChildren(slot.id, drag.sizes, drag.persist)
          }}
        >
          {slot.children.map((child) => (
            <Splitter.Panel key={child.id} min={80} size={child.size}>
              <SlotView
                slot={child}
                depth={depth + 1}
                inRow
                editing={editing}
                ctx={ctx}
                onClear={props.onClear}
                onDelete={props.onDelete}
                onSplit={props.onSplit}
                onResizeChildren={props.onResizeChildren}
              />
            </Splitter.Panel>
          ))}
        </Splitter>
      </ProCard>
    )
  }

  return (
    <ProCard className="slot-card" bordered style={{ height: '100%' }} bodyStyle={{ height: '100%', padding: 0 }}>
      <div className="slot-frame">
        {slot.componentType ? (
          <CardViewport componentType={slot.componentType} ctx={ctx} />
        ) : (
          <section className="pane slot-empty">空槽位</section>
        )}
        {editing ? (
          <div ref={droppable.setNodeRef} className={droppable.isOver ? 'slot-mask is-over' : 'slot-mask'}>
            <div className="slot-mask-actions">
              <Tooltip title="清空">
                <Button
                  size="small"
                  aria-label="清空槽位"
                  icon={<ClearOutlined />}
                  onClick={() => {
                    props.onClear(slot.id)
                  }}
                />
              </Tooltip>
              <Tooltip title="删除">
                <Button
                  size="small"
                  aria-label="删除槽位"
                  icon={<DeleteOutlined />}
                  onClick={() => {
                    props.onDelete(slot.id)
                  }}
                />
              </Tooltip>
              <Tooltip title="横向拆分">
                <Button
                  size="small"
                  aria-label="横向拆分"
                  disabled={!canSplit}
                  icon={<SplitCellsOutlined />}
                  onClick={() => {
                    props.onSplit(slot.id)
                  }}
                />
              </Tooltip>
            </div>
          </div>
        ) : null}
      </div>
    </ProCard>
  )
}
