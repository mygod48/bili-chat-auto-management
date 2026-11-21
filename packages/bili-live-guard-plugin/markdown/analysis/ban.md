# ban

向 B 站提交禁言，并按返回码分类。地址是 `POST https://api.live.bilibili.com/xlive/web-ucenter/v1/banned/AddSilentUser`。正文带 `type`、`hour`、`csrf` 与 `csrf_token`。本场是 `type=2`、`hour=0`。按小时是 `type=1`，`hour` 为小时数。永久是 `type=0`、`hour=-1`。自动禁言仍只发本场。管理员指令和禁言工具可以指定这三种时长；分钟会向上进位成小时。

`0` 记成功。未登录或 csrf 问题记 `login` / `csrf`。权限不足记 `permission`。频率或风控记 `rate`。已经禁言、无效用户、「用户已被撤销禁言」，以及「不能禁言自己」记 `ignored`。其余非 0 记 `unknown`。网络失败记 `failed`，由治理按未知失败处理。统计页日志保留接口 `message` 的短文案和返回码，并附上常见码的原因和处理。「不能禁言自己」不算执行成功。解禁时 `100004` 配「用户已被撤销禁言啦」表示这个 UID 当前不在禁言名单里，不是把当前登录号当成了被解禁的人。

解禁地址是 `POST https://api.live.bilibili.com/xlive/web-ucenter/v1/banned/DelSilentUser`，正文带 `room_id`、`tuid`、`csrf` 和 `csrf_token`。返回码分类和禁言相同。

日志不写 Cookie，也不写整段返回正文。只保留上面的短文案。
