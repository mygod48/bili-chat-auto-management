# 约束

## 运行环境

- Node.js 24 及以上。不为更老的 Node 降级。
- 浏览器只保证 2024 年 6 月之后的 Chrome 和 Edge，最低是 Chrome 127 与 Edge 127。扩展清单写 `minimum_chrome_version: "127"`。
- Firefox、Safari，以及其他 Chromium 浏览器，本期不保证。

## 权限与执行

- 单直播间、单账号。
- 自动禁言默认关闭。扩展没有禁言按钮，也不调用禁言接口。
- 只有 `REMOVED` 且 `HIGH` 的裁决可以进入执行，并且还要同时满足配置开关、运行态 `armed`、来源为模型或本地刷屏规则、白名单、自检、每分钟限额和熔断。失败的禁言请求也计入本分钟限额。
- `effective_ban_enabled` 只在 `armed` 时为真。关闭自动禁言时仍做判断，并把本会禁言的记录写成 `suppressed`。
- 永久禁言不自动执行。自动禁言只在 `ban_hour` 为 0 时发送，请求是本场：`type=2`、`hour=0`。不能只传 `hour=0` 而不带 `type`，否则 B 站当成永久。管理员指令和禁言工具可以另选本场、按小时（`type=1`）或永久（`type=0`、`hour=-1`）。分钟向上进位成小时。
- 不能禁言当前执行账号。接口文案「不能禁言自己哦」记 `ignored`，不算成功，也不算未知失败。
- 「本直播间」名单来自 `GetSilentUserList`，包含主播和其他房管做的禁言，不只是本插件发出的请求。`msg` 为空是直接禁言，有内容是弹幕禁言。这个接口没有搜索参数。
- 弹幕连接请求必须带浏览器 User-Agent。只带 Cookie 时 `getDanmuInfo` 返回 `-352`。
- 连续两个有失败且没有成功的执行分钟进入熔断，必须人工恢复。连续解析失败只告警，不因此熔断。
- 登录 UID 与当前执行账号不同时不自动更换 Cookie。
- 链接上的数字不能直接当作 `room_id`。扩展同步的房间号优先于按主播 UID 查到的房间号。
- 房管接口失败时不能显示成「无管理权限」。主播身份由 UID 相等决定，不依赖房管列表。房管列表使用 `xlive/app-ucenter/v1/roomAdmin/get_by_uid`。

## 秘密

- `SESSDATA`、`bili_jct` 和 plugin token 不写进仓库、日志、弹窗错误和模型提示词。
- token 存在扩展的 `chrome.storage.local`，以及插件目录 `~/.dsh/storages/barrage_guard/session.json`。该文件权限尽量收成仅所有者可读写。
- SQLite 只存弹幕、裁决、运行状态和告警，不存 Cookie。
- 这些值不进入发给模型的提示词。

## 文档

行为、接口、状态机、表结构、路由或配置变化时，同一改动里更新对应说明。每个子包的源文件与该包 `markdown/` 一一对应。项目目标和上面的约束分别写在 `docs/goals.md`、`docs/architecture.md` 和本文件。
