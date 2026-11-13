# inspect

一次权限检查加一次同步。background 和测试都走这里，Chrome API 由调用方注入。

没有直播间 URL 或登录 Cookie 不齐时停在错误状态。`syncToPlugin` 为 false 时不做本机同步，缓存命中也不连 DSH。只有房管列表完整且没有接口错误时才写入缓存。

身份判断失败时，即使这次是「立即同步」也不发请求。身份已经确定且要求同步时，同步失败只写 `sync`，`phase` 仍是 `ready`。
