# merge

同一批里同一个 UID 合并成一条 `user_verdicts`。裁决取 `BANNED > FLAGGED > APPROVED`，信心取 `HIGH > MEDIUM > LOW`，两项各自取最高，可以来自不同弹幕。类别、来源、理由和触发弹幕跟随最终裁决的那一条，不取这一批里的第一条或该用户的最后一条。
