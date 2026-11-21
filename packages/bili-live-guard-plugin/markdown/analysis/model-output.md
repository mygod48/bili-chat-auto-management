# model-output

抽检沿用完整数组：元素是 `{msg_id, verdict, confidence, category, reason}`，`verdict` 含 `APPROVED`。实时审核只收下 `BANNED` 或 `FLAGGED`；返回里没有的编号在本地记为 `APPROVED`。编号可以是短编号，也可以仍是原来的 `msg_id`。模型若仍写出旧的 `REMOVED`，按 `BANNED` 收下。`confidence` 是 `HIGH|MEDIUM|LOW`。

实时审核里，数组中有任何一条读不懂，整批作废。缺少的编号不算作废。抽检展示仍按条读取能读懂的元素。理由或类别为空时，`BANNED` 降为 `FLAGGED`，`HIGH` 降为 `MEDIUM`，不会把更低的信心升到 `HIGH`。

原文按 2KB 截断后写入 `batches.excerpt`。连续解析失败计数在成功时归零；正好连续 3 批失败时发告警，不打开禁言熔断。
