# types

扩展内部共用的状态、缓存和消息形状。同步正文、Cookie 三字段和本机端口来自 `bili-live-guard-typings`，这里再导出给扩展自己的模块。

`GuardStatus` 是 popup 唯一读取的结果。`phase` 只表示权限检查有没有完成：`ready` 时身份已知，同步失败放在 `sync`，不把身份冲掉。`sync.reason === 'timeout'` 表示 3 秒内没有收到 DSH 返回。`error` 表示房间或登录态不足以做出身份判断。

缓存条目只保存房间信息和房管房间号，不保存 Cookie 或 token。`TOKEN_STORAGE_KEY` 在 `chrome.storage.local`；状态和权限缓存放在 `chrome.storage.session`。

改字段时同时改 `inspect`、`popup` 和对应测试。
