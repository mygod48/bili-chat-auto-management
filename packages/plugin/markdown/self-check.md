# self-check

执行前最多每 60 秒做一次。先请求 `https://api.bilibili.com/x/web-interface/nav`，要求 `isLogin` 且 `mid` 等于当前执行 UID。

执行 UID 与主播 UID 相同则通过。否则请求 `https://api.live.bilibili.com/xlive/app-ucenter/v1/roomAdmin/get_by_uid`，列表里要有当前真实房间号。不使用已经 404 的 `xlive/xuser/v1` 路径。失败时本分钟不再发出禁言。
