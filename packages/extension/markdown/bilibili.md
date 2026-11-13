# bilibili

解析两个只读接口，并发出它们的 URL。

`room/v1/Room/get_info` 的 `data.room_id` 是真实房间号，`data.uid` 是主播 UID，`data.short_id` 为 0 表示没有短号。调用方传入的数字只出现在请求 URL 里。

房管列表用 `xlive/app-ucenter/v1/roomAdmin/get_by_uid`。`xlive/xuser/v1` 下的同名路径已经返回 HTTP 404，不能再用。未登录时这个新路径返回 `code: -101`，不是 404。响应接受顶层数组、`data.data` 或 `data.list`。房间号只认 `roomid` 或 `room_id`，不把条目里的 `uid` 当成房间。响应带 `page.total_count` 且大于已返回条数时，列表标记为不完整。

`code !== 0` 时把 code 和 message 原样放进错误，不把响应体写进日志。
