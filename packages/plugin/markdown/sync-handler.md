# sync-handler

校验扩展发来的 `POST /api/v1/session/sync`。

`X-Plugin-Token` 必须等于正文里的 `cookies.bili_jct`。对上以后返回 HTTP 200 和 `{ "ok": true, "message": "synced" }`。token 不一致返回 401。正文不是 JSON，或缺少 `room_id`、`login_uid`，返回 400。

这里不记录 Cookie 内容。
