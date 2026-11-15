import { Empty, List, Typography } from 'antd'
import { messageDate } from '../format.ts'
import { useStickToBottom } from '../hooks/useStickToBottom.ts'
import type { DanmuRow } from '../types.ts'

export function DanmuPanel(props: { rows: DanmuRow[] }) {
  const rows = props.rows.slice(-200)
  const stick = useStickToBottom(rows.map((row) => `${row.uid}-${row.ts}-${row.text}`).join('\n'))
  return (
    <section className="pane pane-fill" aria-label="实时弹幕">
      <Typography.Title level={5}>实时弹幕</Typography.Title>
      <div className="scroll-list" ref={stick.ref} onScroll={stick.onScroll}>
        {rows.length === 0 ? (
          <Empty description="还没有弹幕" />
        ) : (
          <List
            dataSource={rows}
            rowKey={(item) => `${item.uid}-${item.ts}-${item.text}`}
            renderItem={(item) => (
              <List.Item>
                <List.Item.Meta
                  title={`${messageDate(item.ts).toLocaleTimeString()}  ${item.uid}  ${item.uname || ''}`}
                  description={item.text}
                />
              </List.Item>
            )}
          />
        )}
      </div>
    </section>
  )
}
