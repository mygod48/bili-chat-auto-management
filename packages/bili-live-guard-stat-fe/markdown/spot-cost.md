# spot-cost

按当前运行时里的弹幕估算抽检开销。审核说明按 379 个字符、中文约 0.6 token 计算；有禁言尺度时再加那句补充说明。用户消息和正式抽检一样，只保留编号和最多 200 字的正文。每条输出按 70 tokens 估算。金额用 DeepSeek Flash 未命中缓存的单价，单位是 CNY，高峰时段翻倍。`tokensPerMinute` 用总计 tokens 除以启动至今的分钟数，不足 1 秒按 1 秒算。命中率是缓存命中 token 合计除以请求 token 合计，四舍五入到整数百分比；请求 token 为 0 时显示 `0%`。平均命中是缓存命中合计除以带回用量的请求次数，四舍五入成整数，后面带 `tokens`；还没有请求时显示 `0 tokens`。界面上的速率单位是 `tokens/min`，token 计数后面带 `tokens`。界面上的「通过 / 警告 / 封禁」对应 `APPROVED`、`FLAGGED`、`BANNED`。
