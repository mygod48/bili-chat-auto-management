# ban

向 B 站提交本场禁言，并按返回码分类。地址是 `POST https://api.live.bilibili.com/xlive/web-ucenter/v1/banned/AddSilentUser`。正文里的 `hour` 固定为 `0`，同时带上 `csrf` 与 `csrf_token`。

`0` 记成功。未登录或 csrf 问题记 `login` / `csrf`。权限不足记 `permission`。频率或风控记 `rate`。已经禁言或无效用户记 `ignored`。其余非 0 记 `unknown`。网络失败记 `failed`，由治理按未知失败处理。

这里不把 Cookie 或返回正文写进日志。
