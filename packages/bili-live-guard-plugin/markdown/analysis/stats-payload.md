# stats-payload

统计页读取的 JSON 形状。页面本身在 `bili-live-guard-stat-fe`，插件的本机 HTTP 把运行时快照按这个结构返回。`overview.danmuEnabled` 是用户是否要求持续连接弹幕，和当前是已连接、重连还是失败无关。
