# sync-handler

校验扩展发来的会话同步。路径是 `bili-live-guard-typings` 里的 `SESSION_SYNC_PATH`（`/api/v1/session/sync`）。

`X-Plugin-Token` 必须等于正文里的 `cookies.bili_jct`。对上以后返回 HTTP 200 和 `{ "ok": true, "message": "synced" }`。不一致返回 401。正文不是 JSON，或缺少 `room_id`、`login_uid`，返回 400。

成功时另外解析出会话，供落库。这里不记录 Cookie 内容。`/api/v1/barrage/batch` 用同一个头与当前执行账号的 `bili_jct` 比较。
