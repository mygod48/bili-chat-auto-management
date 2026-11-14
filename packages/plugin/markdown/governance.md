# governance

执行状态是 `idle`、`armed`、`degraded`、`circuitOpen`。`effective_ban_enabled` 只在 `armed` 时为真。熔断中不能直接武装，要先人工恢复到 `idle`。

真正发出请求还必须同时满足：`auto_ban_enabled`、`armed`、`REMOVED` 且 `HIGH`、来源是模型或 `local_rule/spam`、不在白名单、`ban_hour` 为 0、本分钟已发出的请求数小于限额、自检通过、未熔断，且这一分钟没有被暂停。

关闭自动禁言，或尚未武装时，本会禁言的记录写成 `suppressed`，不调用禁言接口。`ban_hour` 不是 0 时写成 `blocked_permanent`，请求里也不会出现别的时长。

限额按本分钟已发出的请求计算，失败同样计数。登录或 csrf 失败立刻降级。权限不足立刻熔断。频率、风控和未知码暂停本分钟，并算进失败。已禁言或无效用户记 `ignored`，不推进失败周期。连续两个有失败且没有成功的执行分钟进入 `circuitOpen`。
