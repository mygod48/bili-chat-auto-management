# index

DeepSeek Harness 的 Cordis 插件入口，名字是 `bili-live-guard`。`apply` 在当前 fiber 里启动只绑定本机的 HTTP，并在子 fiber `bili-live-guard-collector` 里跑采集器。

两个端口都绑不上时，插件保持未就绪并写一行 `barrage guard is not ready`，不让整个 DSH 进程退出。子 fiber 卸载时关掉采集连接。

不占用 DSH Web 的 3080，也不把 Cookie 挂到带浏览器会话鉴权的 `/api`。模型调用不带 `sessionId`，因此不为每一批弹幕开一条用户可见会话。

`startStandalone` 给 `pnpm --filter bili-live-guard-plugin start` 使用。独立进程在两个端口都被占用时退出。

装进 Harness 时，这个包声明 `dsh.bundle`，补丁是 `cordis.patch.yml`，插入的插件行是 `bili-live-guard-plugin`。在仓库里执行 `dsh plugin --profile web add link:packages/plugin`，然后重启 `dsh web`。统计页仍在本机 7001 或 7071，不在 3080。
