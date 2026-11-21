# room-resolve

没有扩展同步的房间号时，用主播 UID 请求 `https://api.live.bilibili.com/room/v2/Room/room_id_by_uid`。两边都有且不一致时，采集仍用扩展同步的真实房间号，并在统计页告警。

`live_key` 来自 `Room/get_info`。正在直播时用房间号加 `live_time`，否则用 `房间号:offline`。这个值用来区分本场和累计。查房间或场次失败时，日志带上 HTTP 状态或返回码，以及常见码的原因和处理。
