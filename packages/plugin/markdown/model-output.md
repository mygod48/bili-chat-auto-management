# model-output

模型只能输出 JSON 数组，元素是 `{msg_id, verdict, confidence, category, reason}`。`verdict` 是 `REMOVED|FLAGGED|APPROVED`，`confidence` 是 `HIGH|MEDIUM|LOW`。

数组里有任何一条对不上，或缺少本批送去模型的编号，整批作废。理由或类别为空时，`REMOVED` 降为 `FLAGGED`，`HIGH` 降为 `MEDIUM`，不会把更低的信心升到 `HIGH`。

原文按 2KB 截断后写入 `batches.excerpt`。连续解析失败计数在成功时归零；正好连续 3 批失败时发告警，不打开禁言熔断。
