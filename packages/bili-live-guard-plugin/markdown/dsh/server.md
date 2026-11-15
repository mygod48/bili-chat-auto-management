# server

独立启动入口：`pnpm --filter bili-live-guard-plugin start`，源码是 `src/dsh/server.ts`。它调用插件同一套运行时，绑定 `127.0.0.1:7001`，被占用时改用 `7071`。

两个端口都不可用时，这个独立进程退出。嵌在 DSH 里时不退出宿主，只把插件留在未就绪。
