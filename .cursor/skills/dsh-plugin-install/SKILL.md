---
name: dsh-plugin-install
description: >-
  Use when about to edit or already editing
  packages/bili-live-guard-plugin, packages/bili-live-guard-stat-fe, or
  packages/bili-live-guard-typings, including logs, comments, and tests.
  Also use when the user mentions dsh, a plugin tarball, installing or
  removing bili-live-guard-plugin, restarting DeepSeek Harness, or
  ~/.dsh/profiles/*/package.json. Read this skill before the first edit
  and again before the final reply. Listing, stopping, or starting
  DeepSeek Harness.exe belongs to this task when a command check blocks it.
---

# 用 dsh 安装插件

## 触发时机

准备修改 `packages/bili-live-guard-plugin`、`packages/bili-live-guard-stat-fe` 或 `packages/bili-live-guard-typings` 时先读这份技能，不要等改完才读。只改日志、注释或测试也算。

同一次任务里，测试通过后立刻构建、打包、用 `dsh` 安装，然后重启桌面端 Harness。写出最后一条回复之前必须做完。不要只提醒用户自己重启。

列出进程、结束 `DeepSeek Harness.exe`、再启动 `D:/DSHarness/DeepSeek Harness.exe` 都是这次安装的一部分，不是无关的桌面操作。命令若被安全检查拦住，用批准流程重试同一条命令，不要改成跳过重启。

安装、更新、卸载 DSH 插件只运行 `dsh` 命令。profile 目录里的 `package.json` 由 `dsh` 自己改。

## 禁止

不要直接改这些文件，也不要在 profile 目录里跑 `pnpm install`、`pnpm add` 或 `pnpm update` 来代替 `dsh`：

- `~/.dsh/profiles/<profile>/package.json`
- 同目录的 `pnpm-lock.yaml`、`cordis.yml`、`cordis.patch.yml`
- 同目录的 `node_modules`

先用 `PATH` 里的 `dsh`。没有时用 DeepSeek Harness 安装目录下的 `resources/runtime/cli/bin/dsh.cmd`（本机是 `D:/DSHarness/resources/runtime/cli/bin/dsh.cmd`）。两处都没有时停下来说明缺命令。不要改用编辑 `package.json`。

## 安装本仓库的插件

1. 在仓库根目录打包，入口必须是编译后的 `lib/index.js`。
2. 只把打好的 tarball 交给 `dsh`：

```sh
pnpm --filter bili-live-guard-plugin build
dsh plugin --profile desktop add file:<tarball 的绝对路径>
```

3. 安装完成后立刻重启桌面端 Harness，不要只提醒用户自己重启。结束正在运行的 `DeepSeek Harness.exe`，再启动安装目录里的同一个程序。本机是 `D:/DSHarness/DeepSeek Harness.exe`。

`<profile>` 用用户指定的名字。没指定时用 `desktop`。

## 改完插件代码就安装

改动 `packages/bili-live-guard-plugin`、`packages/bili-live-guard-stat-fe` 或 `packages/bili-live-guard-typings` 之后，在结束这次任务前自动做完下面四步，不要等用户再要求安装或重启：

1. 构建被改到的包。统计页或共享类型有改动时，先构建它们，再构建插件，因为插件包把前两者打进 `lib/index.js`。
2. 在仓库根目录把插件打成 tarball，放到 `dist/`。
3. 用 `dsh plugin --profile desktop add file:<该 tarball 的绝对路径>` 安装。版本号没变时，pnpm 会把同一个 `file:` 路径当成已是最新并跳过。先 `dsh plugin --profile desktop remove bili-live-guard-plugin`，再 add 同一次打好的 tarball。装完核对 profile 里 `node_modules/bili-live-guard-plugin/lib/index.js` 和仓库里刚打出来的文件大小一致。
4. 重启桌面端 Harness。结束全部 `DeepSeek Harness.exe` 进程，再启动安装目录里的 `DeepSeek Harness.exe`。确认新进程已经起来。

不要改 profile 的 `package.json`。
