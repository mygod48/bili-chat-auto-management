# http

只绑定 `127.0.0.1`。先 7001，遇到 `EADDRINUSE` 再试 7071。两个都失败时调用方把插件标成未就绪，这个模块自己不退出进程。

- `POST /api/v1/session/sync`：沿用原来的校验和 `{ "ok": true, "message": "synced" }`。成功后落会话。
- `POST /api/v1/barrage/batch`：`X-Plugin-Token` 必须等于当前执行账号的 `bili_jct`。队列已满返回 429。
- `GET /` 与 `GET /stats`：统计页。
- `GET /api/v1/stats`：概览、配置、告警和两个高分榜。
- `GET /api/v1/room-bans?page=`：本直播间禁言列表，每页 10 条。`scan=1&q=` 只取一页 20 条并在本地过滤。
- `POST /api/v1/config`：把正文写入 SQLite。当前统计页没有配置表单，这条路由仍在。
- `POST /api/v1/runtime`：`connect-danmu`、`disconnect-danmu`、`enable-auto-ban`、`disable-auto-ban`、`recheck-ban-permission`、`arm`、`disarm`、`confirm-account`、`reset-circuit`。`connect-danmu` 只把用户意愿设为持续连接，不表示套接字已经连上。`recheck-ban-permission` 在自动禁言开着时重新检查当前账号是不是该房间的主播或房管。
- `POST /api/v1/alerts/act`：对待处理告警执行 `ban` 或 `ignore`。正文可以带一条 `msgId`，或最多 40 条 `msgIds`。禁言的 `hours` 为 2、4、24、0（本场）或 -1（永久）。`draft` 省略或为真时，成功的弹幕会一起交给模型起草一句策略；`draft: false` 只执行忽略或禁言，不起草。响应里的 `appliedIds` 是实际处理过的编号。
- `POST /api/v1/alerts/policy`：把用户改过的那句并入该主播的 `BANNED` 或 `IGNORE` 段。`msgIds` 里每条禁言在 `BANNED` 时都写成这次原因。
- `POST /api/v1/bans/ban`：按 UID、用户名和弹幕正文禁言。`hours` 与告警相同：2、4、24、0（本场）或 -1（永久）。成功后用这条弹幕起草一句 `BANNED` 策略。
- `POST /api/v1/bans/unban`：按 UID 解禁，并用被禁的那条弹幕起草一句 `IGNORE` 策略。
- `POST /api/v1/alerts/draft`：按 `BANNED` 或 `IGNORE` 和一条弹幕再起草一句，不解禁、不封禁。
- `POST /api/v1/spot-check`：正文带 1 到 100 的整数 `count`。取该实例运行时里最近这么多条弹幕做一次抽检，返回每条结论、token 用量和按 Flash 价算出的 CNY 金额。字段名是 `costCny`。不写库，也不禁言。
- `GET /api/v1/verdicts.jsonl`：导出裁决，不含 Cookie。

成功同步时标准输出只写 `session sync accepted`。
