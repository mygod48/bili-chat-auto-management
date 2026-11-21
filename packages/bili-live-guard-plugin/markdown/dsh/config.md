# config

Harness 插件详情页不会根据 Config schema 自己画表单。它只渲染浏览器半侧注册的两个 slot：`plugins.bundle.config`（键是包名，出现在描述和组件之间）和 `plugins.row.config`（键是 `bili-live-guard-plugin#bili-live-guard`，点进行组件后的配置页）。`client/client.js` 注册这两处，并用 Host 的 `configForms.get('bili-live-guard')` 读写。同一页顶部显示弹幕连接情况：未连接、已连接、重新连接中、连接失败。连接失败后采集器等 15 秒再试。统计页日志会写下弹幕配置、套接字错误和关闭原因。这里还有「连接直播间弹幕」和「断开直播间弹幕」，调用本机 7001 或 7071 的 `/api/v1/runtime`。

设置服务只把 `volatile` 字段放进这份表单。所以「打开统计页」、`anchor_uid`、`spam_window_seconds`（默认 10）、`spam_msg_count_threshold`（默认 5）、`spam_only_when_live`（默认关）、`ban_policy`（禁言尺度，默认空）、`fixed_danmu`（固定抽奖弹幕，默认是人气红包和上舰红包口令），以及折叠的高级项，都标成 volatile。`spam_only_when_live` 打开后，主播下播时不做刷屏计数，也不因刷屏禁言；开播或开播状态未知时仍检测。主播预设对话框里也有这个开关。禁言尺度输入框上方是只读的默认尺度，悬停高亮并提示「点击复制」，点击后写入剪贴板。高级项里是 `auto_ban_enabled=false`、`ban_rate_limit_per_min=10`、`ban_hour=0`、`whitelist_uids`、`temperature=0.2`。`ban_hour` 仍只约束自动禁言：0 表示本场，其他值不自动发送。`advanced` 本身只折叠，不再套一层 volatile。`provider` 和 `model` 仍隐藏。统计明细不放进这个表单。宿主插件在 settings 服务上登记 `configure({ auto: false })`，避免和这份自带页面重复。

`provider` 和 `model` 可空。空着时使用已注册的 DeepSeek 路由。启动时如果 SQLite 里已经有配置，就盖过插件种子。桌面表单的 `loader/volatile-update` 只替换内存里的配置，不写这张表。当前统计页没有配置表单。
