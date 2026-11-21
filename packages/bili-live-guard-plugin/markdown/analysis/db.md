# db

SQLite 文件是 `~/.dsh/storages/barrage_guard/records.sqlite`，使用 WAL。测试可以传入别的目录。文件权限尽量收成仅所有者可读写。

表：

- `raw_messages`：原始弹幕，按接收时间保留 7 天
- `user_verdicts`：按用户合并后的裁决，跨场保留，用 `live_key` 区分本场和累计
- `batches`：一批的处理结果。解析失败时 `status=PARSE_ERROR`，`excerpt` 最长 2KB
- `ban_attempts`：本插件本会禁言或已经发出的记录。本场列表用它，弹幕和理由取禁言当时记下的那条异常弹幕，不拿该用户最后一条弹幕补。本直播间名单不读这张表
- `raw_messages.handled_mode`：空表示还没处理。`handled_result` 是 `session`、`permanent`、`hours:N` 或 `ignore`
- `raw_messages.auto_settled`：写入这条弹幕时记下的展示归属，之后不再跟「自动禁言」或「只在主播开播时检测刷屏并禁言」的开关走。当时自动禁言关闭，未处理的 `FLAGGED` 和 `BANNED` 留在待处理。当时自动禁言打开，模型给出的 `BANNED` 直接进已处理；没单独记下处理方式时按自动处理和本场封禁展示。本地刷屏（`category=spam` 且 `source=local_rule`）只有写入时自动禁言和「只在主播开播时检测刷屏并禁言」都打开才同样直接进已处理，否则留在待处理，直到人工封禁或忽略。这个字段是 0 的旧记录保持待处理
- `raw_messages.prior_json`：告警或自动禁言对应的那条弹幕写入时，记下同一用户在它之前的最多 10 条弹幕，含发送时间。普通弹幕不记
- `runtime_state`：配置、治理快照、连续解析失败次数。不存放 Cookie
- `alerts`：统计页上的告警

高分用户有两个独立查询：是否存在 `BANNED` 且 `HIGH`，以及 `(BANNED + FLAGGED) / 弹幕数`。旧记录里的 `REMOVED` 在打开数据库时改成 `BANNED`。
