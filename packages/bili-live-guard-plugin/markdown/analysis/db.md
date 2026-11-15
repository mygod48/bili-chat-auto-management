# db

SQLite 文件是 `~/.dsh/storages/barrage_guard/records.sqlite`，使用 WAL。测试可以传入别的目录。文件权限尽量收成仅所有者可读写。

表：

- `raw_messages`：原始弹幕，按接收时间保留 7 天
- `user_verdicts`：按用户合并后的裁决，跨场保留，用 `live_key` 区分本场和累计
- `batches`：一批的处理结果。解析失败时 `status=PARSE_ERROR`，`excerpt` 最长 2KB
- `ban_attempts`：本插件本会禁言或已经发出的记录。本场列表用它。没有裁决时，用户名和弹幕从同一 UID 最近一条非空弹幕补上。本直播间名单不读这张表
- `runtime_state`：配置、治理快照、连续解析失败次数。不存放 Cookie
- `alerts`：统计页上的告警

高分用户有两个独立查询：是否存在 `REMOVED` 且 `HIGH`，以及 `(REMOVED + FLAGGED) / 弹幕数`。
