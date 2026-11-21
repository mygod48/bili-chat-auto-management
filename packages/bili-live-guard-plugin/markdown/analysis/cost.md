# cost

从宿主补全流里读取本次用量。`inputTokens` 按未缓存输入使用，不再减去缓存命中。只有 `prompt_tokens` 时，未缓存输入是它减去 `prompt_cache_hit_tokens`；若另有 `prompt_cache_miss_tokens`，未缓存输入用这个字段。

金额按 DeepSeek Flash 现行空闲价计算，单位是 CNY：未缓存输入每百万 tokens 1 元，缓存命中 0.02 元，缓存写入与未缓存输入同价 1 元，输出 4 元。周一到周五 UTC 01:00–04:00 和 06:00–10:00 按 2 倍。合计 tokens 是这四桶相加。
