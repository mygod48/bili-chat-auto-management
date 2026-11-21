# types

统计页用到的快照、房间禁言行和管理员对话。字段跟插件 `/api/v1/stats` 和 `/api/v1/room-bans` 对齐。`danmuEnabled` 表示用户打开了持续连接，默认关闭，不表示当前已经连上。`banPermission` 是自动禁言打开后的主播或房管检测结果。`runTokens`、`runStartedAt`、`runCostCny` 是采集器开关开着期间的模型消耗，金额单位是 CNY。关掉后不再累加，速率用的时长也不再增加。`runCacheHitTokens` 是缓存命中 token 合计，`runPromptTokens` 是请求 token 合计（未缓存输入加缓存命中），`runCalls` 是带回用量的请求次数。命中率是前两项相除，平均命中是缓存命中合计除以请求次数。抽检响应里的金额字段是 `costCny`。`config.ban_policy` 用来估算抽检开销。`handledDanmu` 是已处理告警。告警和禁言可以带 `prior`，本场禁言可以带 `msgId`。
