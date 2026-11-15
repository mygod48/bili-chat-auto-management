# index

DeepSeek Harness 的 Cordis 插件入口，名字是 `bili-live-guard`。`apply` 在当前 fiber 里启动只绑定本机的 HTTP，并在子 fiber `bili-live-guard-collector` 里跑采集器。

两个端口都绑不上时，插件保持未就绪并写一行 `barrage guard is not ready`，不让整个 DSH 进程退出。子 fiber 卸载时关掉采集连接。

不占用 DSH Web 的 3080，也不把 Cookie 挂到带浏览器会话鉴权的 `/api`。模型调用不带 `sessionId`，因此不为每一批弹幕开一条用户可见会话。

`startStandalone` 给 `pnpm --filter bili-live-guard-plugin start` 使用。独立进程在两个端口都被占用时退出。

装进 Harness 的入口是编译后的 `lib/index.js`，源码在 `src/dsh/index.ts`。`node_modules` 里的 TypeScript 不会被 Node 剥类型，所以不能把这份源码当成包入口。补丁仍是 `cordis.patch.yml`。配置表单在 `client/client.js`，由 `package.json` 的 `dsh.client` 和 `./client` 导出交给桌面插件页。采集在 `src/collector`，分析和禁言在 `src/analysis`。统计页来自子包 `bili-live-guard-stat-fe`，仍由本机 7001 或 7071 送出。在仓库里执行 `pnpm --filter bili-live-guard-plugin build`，再 `dsh plugin --profile desktop add` 打好的 tarball，然后重启桌面端。
