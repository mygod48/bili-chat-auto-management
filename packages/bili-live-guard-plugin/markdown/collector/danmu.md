# danmu

把 `DANMU_MSG` 收成采集器要上报的一条弹幕。其他指令直接丢掉。

用户编号和昵称来自 `info[2]`。正文是 `info[1]`。房管看 `info[2][2]` 或扩展字段里的管理员标记，舰长看 `info[7]` 或扩展字段里的舰队等级。编号优先用扩展 JSON 里的 `id_str`。纯表情弹幕会带上 `emoticonOnly`。粉丝牌等级优先读 `info[3]` 的第一项，没有时再读扩展 JSON 里 `user.medal.level`，只保留 1 到 40 的整数。
