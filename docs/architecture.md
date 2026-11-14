# 架构

```mermaid
flowchart LR
  ext[Chrome扩展] -->|POST_session_sync| loopback[本机7001或7071]
  loopback --> plugin[DSH插件]
  plugin --> collector[采集器]
  collector -->|POST_barrage_batch| plugin
  plugin --> model[DeepSeek无工具补全]
  plugin --> db[(SQLite)]
  loopback --> stats[统计页]
```

扩展和插件只通过本机 HTTP 通信。扩展不直接连弹幕 WebSocket，也不调用禁言接口。DSH 自带 Web 仍用默认端口，不承载 Cookie。

## 扩展

服务工作线程在这些时机检查身份：安装、浏览器启动、活动标签进入直播间、`SESSDATA` 新增或变更。发给 DSH 的同步只发生在用户点击「立即同步」。这次点击从 Cookie 读取 `bili_jct` 作为插件 token，复制到剪贴板，并在 3 秒内等待成功报文。

链接里的数字只是入口号。扩展请求 `Room/get_info`，用返回的 `room_id` 和主播 `uid`。房管身份来自 `xlive/app-ucenter/v1/roomAdmin/get_by_uid`，并且只按真实 `room_id` 过滤。`xlive/xuser/v1` 下的同名接口已经 404。主播身份是登录 UID 与主播 UID 相同。

同步正文：

```json
{
  "cookies": { "SESSDATA": "...", "bili_jct": "...", "DedeUserID": "..." },
  "room_id": 12345678,
  "anchor_uid": 987654,
  "login_uid": 111222,
  "source": "extension",
  "ts": 1700000000.0
}
```

请求头 `X-Plugin-Token` 的值就是 `bili_jct`。先试 7001，连接失败再试 7071，整次不超过 3 秒。成功报文是 `{ "ok": true, "message": "synced" }`。

同一入口号和登录 UID 的权限请求缓存 60 秒。标签更新去抖 800 毫秒。Cookie 变更节流 2 秒，并清掉这份缓存。

## 插件

`packages/plugin` 是 Cordis 插件 `bili-live-guard`，包名 `bili-live-guard-plugin`。`cordis.patch.yml` 把它插入 profile。本地安装是 `dsh plugin --profile web add link:packages/plugin`，装完要重启 `dsh web`。它在自己的 fiber 里另起只绑定 `127.0.0.1` 的 HTTP：先 7001，被占用再试 7071。两个都失败则插件未就绪，不退出 DSH。DSH 设置卡只放「打开统计页」。一级配置和默认折叠的高级项在统计页上改，不要求填房间号。

同步成功后把会话写入 `~/.dsh/storages/barrage_guard/session.json`。登录 UID 与当前执行账号不同时标记待确认，不自动换执行用的 Cookie。同 UID 的 Cookie 可以直接更新。

采集器在子 fiber 里用 `tiny-bilibili-ws` 连接一个房间。房间号优先用扩展同步值；没有时用 `anchor_uid` 调 `room/v2/Room/room_id_by_uid`。两者冲突时用扩展值，并在统计页告警。心跳 30 秒，90 秒无回包或无弹幕则重连。采集器把窗口 `POST` 到同进程的 `/api/v1/barrage/batch`，自己不写 SQLite。

分析服务串行消费，队列上限 8。模型只做一次无工具补全，不为本批开用户可见会话。输出必须是 JSON 数组；解析失败则整批作废且本批零禁言。连续 3 批解析失败只告警。同一 UID 在同一窗口合并成一条裁决。

SQLite 在 `~/.dsh/storages/barrage_guard/records.sqlite`，WAL。`raw_messages` 保留 7 天，`user_verdicts` 跨场保留，用 `live_key` 区分本场。

自动禁言默认关闭。`effective_ban_enabled` 只在运行态 `armed` 时为真。关闭时仍走完整判断，本会禁言的记录写成 `ban_attempts.status=suppressed`。真正调用 `AddSilentUser` 时 `hour` 固定为 0；配置里写成别的时长（包括永久）不发送。连续两个有失败且没有成功的执行分钟进入 `circuitOpen`，必须在统计页人工恢复。
