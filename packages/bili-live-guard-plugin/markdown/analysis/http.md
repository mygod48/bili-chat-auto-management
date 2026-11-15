# http

只绑定 `127.0.0.1`。先 7001，遇到 `EADDRINUSE` 再试 7071。两个都失败时调用方把插件标成未就绪，这个模块自己不退出进程。

- `POST /api/v1/session/sync`：沿用原来的校验和 `{ "ok": true, "message": "synced" }`。成功后落会话。
- `POST /api/v1/barrage/batch`：`X-Plugin-Token` 必须等于当前执行账号的 `bili_jct`。队列已满返回 429。
- `GET /` 与 `GET /stats`：统计页。
- `GET /api/v1/stats`：概览、配置、告警和两个高分榜。
- `GET /api/v1/room-bans?page=`：本直播间禁言列表，每页 10 条。`scan=1&q=` 只取一页 20 条并在本地过滤。
- `POST /api/v1/config`：把正文写入 SQLite。当前统计页没有配置表单，这条路由仍在。
- `POST /api/v1/runtime`：`connect-danmu`、`disconnect-danmu`、`enable-auto-ban`、`disable-auto-ban`、`arm`、`disarm`、`confirm-account`、`reset-circuit`。`connect-danmu` 只把用户意愿设为持续连接，不表示套接字已经连上。
- `GET /api/v1/verdicts.jsonl`：导出裁决，不含 Cookie。

成功同步时标准输出只写 `session sync accepted`。
