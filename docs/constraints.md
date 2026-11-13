# 约束

## 运行环境

- Node.js 24 及以上。不为更老的 Node 降级。
- 浏览器只保证 2024 年 6 月之后的 Chrome 和 Edge，最低是 Chrome 127 与 Edge 127。扩展清单写 `minimum_chrome_version: "127"`。
- Firefox、Safari，以及其他 Chromium 浏览器，本期不保证。

## 权限与执行

- 单直播间、单账号。
- 自动禁言默认关闭。扩展没有禁言按钮，也不调用禁言接口。
- 将来只有 `REMOVED` 且 `HIGH` 的裁决可以执行，并且还要同时满足开关、白名单、自检、每分钟限额和熔断。
- 永久禁言不自动执行。
- 链接上的数字不能直接当作 `room_id`。
- 房管接口失败时不能显示成「无管理权限」。主播身份由 UID 相等决定，不依赖房管列表。

## 秘密

- `SESSDATA`、`bili_jct` 和 plugin token 不写进仓库、日志和弹窗错误。
- token 只存在扩展的 `chrome.storage.local`，以及将来插件目录里权限收紧的文件。
- 这些值不进入发给模型的提示词。

## 文档

行为、接口、状态或配置变化时，同一改动里更新对应说明。扩展源文件与 `packages/extension/markdown/` 一一对应。项目目标和上面的约束分别写在 `docs/goals.md`、`docs/architecture.md` 和本文件。
