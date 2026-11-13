# 架构

```mermaid
flowchart LR
  ext[Chrome扩展] -->|POST_session_sync| loopback[本机7001或7071]
  loopback --> plugin[DSH同步服务]
  plugin --> collector[采集器]
  collector -->|POST_barrage_batch| plugin
  plugin --> db[(SQLite)]
```

扩展和未来的插件只通过本机 HTTP 通信。扩展不直接连弹幕 WebSocket，也不调用禁言接口。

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

`packages/plugin` 现在只提供同步应答：监听 `127.0.0.1:7001`，被占用时改用 `7071`。token 与正文里的 `bili_jct` 一致时返回成功报文。采集器、DeepSeek 批处理和禁言还没接上。

统计页预定由同一个本机端口提供。DSH 自带的 Web 端口保持默认，不承载 Cookie。
