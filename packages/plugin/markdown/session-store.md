# session-store

会话放在 `session.json`，权限尽量收成仅所有者可读写。文件里分 `execution` 和 `pending`，各自有登录 UID、房间号、主播 UID 和 Cookie。

第一次同步写入 `execution`。同一个 UID 再次同步时只更新这一份。不同 UID 写入 `pending`，原来的执行 Cookie 保持不变，直到统计页确认。确认后 `pending` 变成新的 `execution`，自检缓存作废。

统计接口只返回 UID 和房间号，不返回 Cookie。
