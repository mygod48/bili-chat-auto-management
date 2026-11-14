# merge

同一批里同一个 UID 合并成一条 `user_verdicts`。裁决取 `REMOVED > FLAGGED > APPROVED`，信心取 `HIGH > MEDIUM > LOW`，两项各自取最高，可以来自不同弹幕。类别、来源和理由跟随最终裁决的那一条。
