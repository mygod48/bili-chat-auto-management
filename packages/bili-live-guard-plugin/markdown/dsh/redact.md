# redact

日志行里出现 `SESSDATA`、`bili_jct` 或 `token` 时不打印。`logInfo` 同时写到控制台，并在运行时挂上统计页日志。

标准输出只接受不含 `SESSDATA`、`bili_jct` 和 `token` 这个词的行。同步成功固定写 `session sync accepted`。
