# tools

把禁言和解禁注册成 DSH 可以直接调用的工具。服务名是 `tools`。注册要等这个服务出现，用 `ctx.inject(['tools'], …)`，不要在 `apply` 一开始读 `ctx.tools`。宿主没有这个服务时只记一行日志，插件照常启动。

- `bili_live_guard_ban_user`：参数 `uid`，可选 `hours`。不填或 0 是本场（`type=2`），正整数是小时（`type=1`），`-1` 是永久（`type=0`）。
- `bili_live_guard_unban_user`：参数 `uid`。对当前房间调用 `DelSilentUser`。

两个工具都使用已经同步的执行账号。没有登录态或房间号时返回失败说明，不发请求。

- `bili_live_guard_get_ban_policy`：参数 `anchor_uid`。读取该主播预设里的禁言策略。没有单独保存时返回默认尺度。
- `bili_live_guard_set_ban_policy`：参数 `anchor_uid` 和 `policy`。写回该主播全部预设，并让正在跑的实例换成新策略。写回前先做一次文字和语序整理。
- `bili_live_guard_operate_ban_policy`：参数 `anchor_uid` 和 `instruction`。按说明增删改这个主播的规则，然后自动整理。整理只改措辞和语序，不改含义。
- `bili_live_guard_get_current_ban_policy`：没有参数。只有一个正在监控的主播时返回该主播的规则；有多个时按主播列出。没有实例时，只有一个预设就返回它，有多个预设则全部列出。
- `bili_live_guard_tidy_ban_policy`：可选 `anchor_uid`。只整理文字和语序。不填时整理当前唯一主播；有多个主播时要求指定 UID。

这些工具和禁言工具一样，写在插件里，随 `lib/index.js` 一起打包。宿主加载插件后向 `tools` 服务注册，不需要另装一个包。
