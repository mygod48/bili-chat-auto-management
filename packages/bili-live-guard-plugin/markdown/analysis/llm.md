# llm

用当前 fiber 上已经配置的 `llm` 服务做一次补全。不传工具，不传会话编号，`temperature` 来自配置，默认 0.2。用户消息按宿主要求写成 `content: [{ type: 'text', text }]`，不把整段字符串直接交给 `stream`。

开始补全记 `info`。结束时记下 finish kind、字符数、token 合计，以及 `prompt`（未缓存输入加缓存命中）、`output`、`cacheHit`、`cacheMiss`、`cacheWrite`、`hitRate`、`cny` 和 `peak`。没有读到用量时记 `usage=missing`。流里的 `usage` 会留下，供抽检计算金额。采集器开关开着时才累计进总览的本次运行消耗。失败记 `warn`，带上宿主返回的 failure 文本，并附上常见 HTTP 码或「没有路由」的原因和处理。含登录态或 token 字样的内容会先打码。

未指定 `provider` / `model` 时，优先选名称里带 DeepSeek 的路由，否则用第一个可用路由。没有可用路由时，这一批记为模型没有返回，不禁言，也不因此熔断。
