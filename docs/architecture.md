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

`packages/bili-live-guard-plugin` 是 Cordis 插件 `bili-live-guard`，包名 `bili-live-guard-plugin`。源码分成三块：`src/dsh` 是插件入口、配置和工具注册，`src/collector` 是弹幕采集，`src/analysis` 是审核、禁言和本机 HTTP。监控页是独立子包 `packages/bili-live-guard-stat-fe`，由这个 HTTP 送出。扩展在 `packages/bili-live-guard-extension`。两边共用的同步类型在 `packages/bili-live-guard-typings`。`cordis.patch.yml` 把它插入 profile，条目 id 是 `bili-live-guard`。装进桌面端只运行 `dsh plugin --profile desktop add`，指向打好的 tarball，不要手改 profile 的 `package.json`。统计页和共享类型是插件的开发依赖，已经打进 `lib/index.js`，安装时不会再去 npm 下载它们。同一个版本号的 `file:` 包如果内容变了，pnpm 会当成已是最新而跳过，要先 `dsh plugin --profile desktop remove bili-live-guard-plugin` 再 add。包入口必须是编译后的 `lib/index.js`；Node 不会剥 `node_modules` 里的 TypeScript，不能把 `src/index.ts` 当入口。装完必须重启 Harness，否则进程里仍是旧代码。它在自己的 fiber 里另起只绑定 `127.0.0.1` 的 HTTP：先 7001，被占用再试 7071。两个都失败则插件未就绪，不退出 DSH。

插件详情页不会单靠 schema 画表单，只渲染 `client/client.js` 注册的 `plugins.bundle.config` 和 `plugins.row.config`。页顶是弹幕连接情况：未连接、已连接、重新连接中、连接失败，并带连接和断开弹幕的按钮。表单里有打开统计页、主播 UID、刷屏时间窗、刷屏条数和禁言尺度；高级项默认折叠，含自动禁言、每分钟上限、自动禁言时长、白名单和温度。`advanced` 只折叠，不再套一层 volatile。禁言尺度默认空。输入框上方是只读的默认尺度，悬停高亮并提示「点击复制」，点击写入剪贴板。非空时附在弹幕审核和管理员指令的提示后面，和默认冲突时以补充为准。`provider` 和 `model` 仍隐藏。统计明细不在这个表单里。

同步成功后把会话写入 `~/.dsh/storages/barrage_guard/session.json`。登录 UID 与当前执行账号不同时标记待确认，不自动换执行用的 Cookie。同 UID 的 Cookie 可以直接更新。

采集器在子 fiber 里用 `tiny-bilibili-ws` 连接一个房间。请求头必须带浏览器 User-Agent 和 Referer；只带 Cookie 时，B 站 `getDanmuInfo` 返回 `-352`，套接字马上关闭。房间号优先用扩展同步值；没有时用 `anchor_uid` 调 `room/v2/Room/room_id_by_uid`。两者冲突时用扩展值，并在统计页告警。心跳 30 秒，90 秒无回包则重连。没有弹幕本身不重连。失败后先显示连接失败，15 秒再试。失败日志包含弹幕配置返回、套接字错误和关闭码。采集器把窗口 `POST` 到同进程的 `/api/v1/barrage/batch`，自己不写 SQLite。同一连接还听 `ROOM_BLOCK_MSG`：带用户名时统计页立刻重拉当前禁言页；没有用户名则视为不完整，等到鼠标离开「禁言用户」后的每分钟刷新。

分析服务串行消费，队列上限 8。模型只做一次无工具补全，不为本批开用户可见会话。输出必须是 JSON 数组；解析失败则整批作废且本批零禁言。连续 3 批解析失败只告警。同一 UID 在同一窗口合并成一条裁决。

SQLite 在 `~/.dsh/storages/barrage_guard/records.sqlite`，WAL。`raw_messages` 保留 7 天，`user_verdicts` 跨场保留，用 `live_key` 区分本场。

自动禁言默认关闭。`effective_ban_enabled` 只在运行态 `armed` 时为真。关闭时仍走完整判断，本会禁言的记录写成 `ban_attempts.status=suppressed`。自动禁言调用 `AddSilentUser` 时用 `type=2`、`hour=0`，表示本场；只传 `hour=0`、不带 `type` 时，B 站会当成永久。配置里的时长不是 0 时不自动发送。管理员指令和禁言工具可以另选本场、按小时或永久：按小时是 `type=1`，永久是 `type=0` 且 `hour=-1`。说了分钟就向上进位成小时，并在回复里写明。禁言自己时接口返回 `不能禁言自己哦`（`100004`），记 `ignored`，不算成功，也不推进熔断。日志只留这句短文案和返回码。

DSH 工具要等宿主 `tools` 服务，用 `ctx.inject(['tools'], …)` 注册，不能在 `apply` 一开始读 `ctx.tools`。工具是 `bili_live_guard_ban_user`（`uid`，可选 `hours`）和 `bili_live_guard_unban_user`（`uid`）。

统计页是 React 和 Ant Design 页面，构建后打进插件的 `lib/index.js`，由本机 7001 或 7071 送出，不嵌进插件配置。默认两列：`status` 是总览和禁言，`live` 是实时弹幕和告警控制。列宽、槽位高度和横向拆分边界可以拖。右上角「布局」进入编辑后，蒙层接收卡片拖入，并可清空、删除或横向拆分槽位；保存写入 `localStorage` 键 `bili-live-guard-stat-fe.layout`，取消回到进入编辑前的树。同一张卡片同时只在一个槽位。总览里采集器状态下面的开关是用户是否要求持续连接（`danmuEnabled`），不跟着已连接、重连或失败变化。打开后采集器会一直重试，关掉后停在未连接。UID 和房间号不使用千位分隔符。左下「本场直播」读 SQLite 里这个插件的禁言记录；没有裁决时按 UID 找最近一条带用户名的弹幕，还没有就向用户卡片接口补一次，只记在内存。左下「本直播间」不读这张表，改读 `GetSilentUserList`。`msg` 为空是直接禁言，有内容是弹幕禁言。每页 10 条，默认第一页。这个接口没有搜索参数；搜索按钮在输入框右侧，点击后防抖 1 秒，然后按每页 20 条、间隔 0.5 秒逐页在本地过滤，新搜索中止上一轮。鼠标停在「禁言用户」区域时不刷新，离开后每分钟再拉当前页。管理员抽屉最多 50 轮用户消息，不落盘，发给模型只带最近 6 条。模型回复不要写成已经执行；接口短文案附在后面。服务端日志每条一行，标题右侧可下载，文件名带本地日期时间。补全用 `content: [{ type: "text", text }]`。失败时保留宿主的 failure 文本。日志里不出现 `SESSDATA`、`bili_jct` 或 token 明文。连续两个有失败且没有成功的执行分钟进入 `circuitOpen`，必须在统计页人工恢复。
