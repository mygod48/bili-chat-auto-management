---
name: dsh-plugin-install
description: >-
  Install, update, or remove a DeepSeek Harness (DSH) plugin only through the
  dsh shell command. After any change to bili-live-guard-plugin,
  bili-live-guard-stat-fe, or bili-live-guard-typings, rebuild, pack, and
  install with dsh, then restart the desktop Harness before finishing. Use when plugin code changed, the user
  asks to install a plugin, pack a tarball into the desktop profile, run dsh
  plugin add, or change ~/.dsh/profiles/*/package.json. Never edit that
  package.json by hand.
---

# 用 dsh 安装插件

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
