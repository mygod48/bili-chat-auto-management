# B站直播弹幕审核

在单个 B 站直播间里采集弹幕，标出攻击性言论和刷屏，并在默认关闭的前提下保留自动禁言能力。浏览器扩展可以安装。本机插件会应答「立即同步」，采集、分析和统计页也在这个插件里。

扩展负责读取本机 Chrome 或 Edge 里的 B 站登录态，确认当前用户是不是这个房间的主播或房管，再把结果同步到 `127.0.0.1:7001`（失败则试 `7071`）。扩展本身不禁言。

插件是 DeepSeek Harness 的 Cordis 插件，也可以单独用 `pnpm --filter bili-live-guard-plugin start` 启动。它只绑定本机回环地址，不改 DSH Web 的 3080。统计页是子包 `bili-live-guard-stat-fe`，由这个端口的首页送出。自动禁言默认关闭：本会禁言的决定记成 `suppressed`，不调用禁言接口。

## 环境

- Node.js 24 及以上
- Chrome 127 或 Edge 127 及以上。其他浏览器本期不保证

## 验证扩展

在仓库根目录执行：

```sh
pnpm install
pnpm test
pnpm build
```

打包结果：

- 解压目录：`packages/bili-live-guard-extension/dist`
- 压缩包：`packages/bili-live-guard-extension/bili-live-guard.zip`

在 Chrome 或 Edge 打开扩展管理页，开启开发者模式，选择「加载已解压的扩展程序」，指向 `packages/bili-live-guard-extension/dist`。压缩包要先解压，再加载解压后的目录。

然后：

1. 用已经登录 B 站的浏览器打开一个直播间。
2. 点扩展图标。弹窗应显示真实 `room_id`、身份和判定依据。短号链接里的数字不应被当成真实房间号。
3. 另开一个终端执行 `pnpm --filter bili-live-guard-plugin start`。回到直播间后点「立即同步」。3 秒内收到成功报文时，弹窗提示已经同步，并且 `bili_jct` 已复制到剪贴板。服务没开时，提示 DSH 服务没有响应。
4. 浏览器打开启动日志里的 `http://127.0.0.1:7001/`（若日志写的是 7071 就打开那个）。页面上可以看采集状态、实时弹幕、禁言名单和告警。采集器开关默认关着，启动时不连接直播间弹幕。打开后表示持续尝试连接，不表示已经连上。自动禁言默认关着。

装进桌面端 DeepSeek Harness：

```sh
pnpm --filter bili-live-guard-stat-fe build
pnpm --filter bili-live-guard-plugin build
pnpm --filter bili-live-guard-plugin pack --pack-destination dist
dsh plugin --profile desktop add file:D:/bili-chat-auto-management/dist/bili-live-guard-plugin-<版本>.tgz
```

tarball 的入口必须是 `lib/index.js`。统计页要先构建，因为它被打进这个文件。不要手改 `~/.dsh/profiles/desktop/package.json`。同一版本号已经装过、只是 tarball 内容变了时，先 `dsh plugin --profile desktop remove bili-live-guard-plugin`，再执行上面的 add。装完要重启 Harness，否则进程里仍是旧代码。插件配置页显示弹幕连接情况和禁言尺度；统计明细在 `http://127.0.0.1:7001/`，7001 被占用时是 7071。

## 文档

- [项目目标](docs/goals.md)
- [架构](docs/architecture.md)
- [约束](docs/constraints.md)

每个子包的源文件在各自 `markdown/` 下有同路径说明。改源文件行为时要一起改这篇说明。`pnpm check:docs` 会检查配对。
