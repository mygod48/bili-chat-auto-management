# http

只绑定 `127.0.0.1`。先 7001，遇到 `EADDRINUSE` 再试 7071。两个都失败时调用方把插件标成未就绪，这个模块自己不退出进程。

- `POST /api/v1/session/sync`：沿用原来的校验和 `{ "ok": true, "message": "synced" }`。成功后落会话。
- `POST /api/v1/barrage/batch`：`X-Plugin-Token` 必须等于当前执行账号的 `bili_jct`。队列已满返回 429。
- `GET /` 与 `GET /stats`：统计页。
- `GET /api/v1/stats`：概览、配置、告警和两个高分榜。
- `POST /api/v1/config`：保存统计页上的配置。
- `POST /api/v1/runtime`：`arm`、`disarm`、`confirm-account`、`reset-circuit`。
- `GET /api/v1/verdicts.jsonl`：导出裁决，不含 Cookie。

成功同步时标准输出只写 `session sync accepted`。
