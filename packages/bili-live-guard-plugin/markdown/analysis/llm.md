# llm

用当前 fiber 上已经配置的 `llm` 服务做一次补全。不传工具，不传会话编号，`temperature` 来自配置，默认 0.2。用户消息按宿主要求写成 `content: [{ type: 'text', text }]`，不把整段字符串直接交给 `stream`。

开始补全记 `info`，结束时记下 finish kind 和字符数。失败记 `warn`，带上宿主返回的 failure 文本。含登录态或 token 字样的内容会先打码。

未指定 `provider` / `model` 时，优先选名称里带 DeepSeek 的路由，否则用第一个可用路由。没有可用路由时，这一批记为模型没有返回，不禁言，也不因此熔断。
