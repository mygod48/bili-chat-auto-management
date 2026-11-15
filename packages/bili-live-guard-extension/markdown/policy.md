# policy

标签和 Cookie 事件的过滤，以及权限缓存是否还新鲜。

`tabs.onUpdated` 只在活动标签、`status === complete`、URL 是直播间时触发。`tabs.onActivated` 只看 URL 是不是直播间。`SESSDATA` 的新增或变更才触发同步；删除忽略。域名是 `bilibili.com` 或其子域。

权限缓存键是 `入口号:登录UID`，60 秒内有效。Cookie 变更的节流间隔是 2 秒。这些函数不访问 Chrome API。
