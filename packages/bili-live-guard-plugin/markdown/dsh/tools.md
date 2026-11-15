# tools

把禁言和解禁注册成 DSH 可以直接调用的工具。服务名是 `tools`。注册要等这个服务出现，用 `ctx.inject(['tools'], …)`，不要在 `apply` 一开始读 `ctx.tools`。宿主没有这个服务时只记一行日志，插件照常启动。

- `bili_live_guard_ban_user`：参数 `uid`，可选 `hours`。不填或 0 是本场（`type=2`），正整数是小时（`type=1`），`-1` 是永久（`type=0`）。
- `bili_live_guard_unban_user`：参数 `uid`。对当前房间调用 `DelSilentUser`。

两个工具都使用已经同步的执行账号。没有登录态或房间号时返回失败说明，不发请求。
