import { PicCenterOutlined } from '@ant-design/icons'
import { Button, Empty, List, Modal, Tooltip } from 'antd'
import { useState } from 'react'
import { messageDate } from '../format.ts'
import type { DanmuRow } from '../types.ts'

export function PriorDanmuButton(props: { rows: DanmuRow[] }) {
  const [open, setOpen] = useState(false)
  const rows = props.rows
  return (
    <>
      <Tooltip title="此前弹幕">
        <Button
          className="prior-danmu-button"
          type="text"
          size="small"
          icon={<PicCenterOutlined />}
          aria-label="此前弹幕"
          onClick={() => {
            setOpen(true)
          }}
        />
      </Tooltip>
      <Modal
        open={open}
        title="此前弹幕"
        footer={null}
        onCancel={() => {
          setOpen(false)
        }}
      >
        {rows.length === 0 ? (
          <Empty description="没有更早的弹幕" />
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
      </Modal>
    </>
  )
}
