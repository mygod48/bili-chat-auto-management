# config

Cordis 配置里，设置卡只露出「打开统计页」，链接到 `http://127.0.0.1:7001/`。7001 被占用时实际页面在 7071。其余字段都隐藏，避免把统计页塞进 DSH 设置表单；`cordis.yml` 仍可以写入初始值。

统计页上的一级项是 `anchor_uid`、`spam_window_seconds`（默认 10）、`spam_msg_count_threshold`（默认 5）。高级项默认折叠：`auto_ban_enabled=false`、`ban_rate_limit_per_min=10`、`ban_hour=0`、`whitelist_uids`、`temperature=0.2`。不要求填写房间号。

`provider` 和 `model` 可空。空着时使用已注册的 DeepSeek 路由。用户在统计页保存之后，SQLite 里的配置优先于这次进程启动时传入的初始值。
