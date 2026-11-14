# filter

一批弹幕按这个顺序处理，刷屏计数保存在进程里，刷新发送不会把它清零：

1. `msg_id` 在 2 分钟内出现过就丢掉。
2. 主播、当前登录 UID、`whitelist_uids`，以及弹幕自带的房管或舰长标记，记 `APPROVED/whitelist`，不进模型。
3. 纯表情、纯数字或空白记 `APPROVED/noise`。
4. 广告模板记 `FLAGGED/ad/local_rule`，不能执行禁言。
5. 同一 UID 在 `spam_window_seconds` 内达到 `spam_msg_count_threshold`，该条 `local_flags.spam=true`，记 `REMOVED/HIGH/spam/local_rule`，不进模型。
6. 其余交给模型。

`shouldFlush` 只决定采集器何时把窗口发出去：40 条，或已等待 2 秒。
