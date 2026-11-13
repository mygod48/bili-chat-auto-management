# sync

把登录态 POST 到本机插件。只有用户点击「立即同步」才发送。先 `127.0.0.1:7001`，连接立刻失败再试 `7071`。整次等待共用 3 秒。

插件 token 是 Cookie 里的 `bili_jct`，放在 `X-Plugin-Token`。成功报文必须是 HTTP 200 且 JSON 里 `ok === true`。3 秒内没有返回，或两个端口都连不上，结果是 `reason: timeout`，界面显示「DSH服务没有响应」。

错误文本不回显 token。Cookie 只出现在请求正文里。
