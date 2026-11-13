# B站直播弹幕审核

在单个 B 站直播间里采集弹幕，标出攻击性言论和刷屏，并在默认关闭的前提下保留自动禁言能力。浏览器扩展可以安装。本机同步服务会应答「立即同步」，采集和禁言还没接上。

扩展负责读取本机 Chrome 或 Edge 里的 B 站登录态，确认当前用户是不是这个房间的主播或房管，再把结果同步到 `127.0.0.1:7001`（失败则试 `7071`）。扩展本身不禁言。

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

- 解压目录：`packages/extension/dist`
- 压缩包：`packages/extension/bili-live-guard.zip`

在 Chrome 或 Edge 打开扩展管理页，开启开发者模式，选择「加载已解压的扩展程序」，指向 `packages/extension/dist`。压缩包要先解压，再加载解压后的目录。

然后：

1. 打开扩展选项页，填入以后插件生成的 token。插件还没启动时可以先填任意值。
2. 用已经登录 B 站的浏览器打开一个直播间。
3. 点扩展图标。弹窗应显示真实 `room_id`、身份和判定依据。短号链接里的数字不应被当成真实房间号。
4. 另开一个终端执行 `pnpm --filter bili-live-guard-plugin start`。回到直播间后点「立即同步」。3 秒内收到成功报文时，弹窗提示已经同步，并且 `bili_jct` 已复制到剪贴板。服务没开时，提示 DSH 服务没有响应。

## 文档

- [项目目标](docs/goals.md)
- [架构](docs/architecture.md)
- [约束](docs/constraints.md)

扩展每个源文件在 `packages/extension/markdown/` 下有同路径说明。改源文件行为时要一起改这篇说明。`pnpm check:docs` 会检查配对。
