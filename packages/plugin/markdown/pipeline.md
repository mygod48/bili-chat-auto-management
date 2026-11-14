# pipeline

`POST /api/v1/barrage/batch` 的正文是最多 40 条 `{msg_id, uid, text, ts, is_admin, is_guard, emoticon_only}`。

处理是串行的，排队加上正在处理的一批最多 8 个，再多就 429。先做本地筛选。需要模型的那一部分失败或无法解析时，整批不写禁言记录；本地已经确定的弹幕仍会留下原始记录。

解析成功后按 UID 合并，再走治理。自检最多 60 秒一次，只在其余执行条件都满足时才打 `nav` 和房管列表。
