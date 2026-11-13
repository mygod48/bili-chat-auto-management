# server

本机弹幕服务目前只回答登录态同步。绑定 `127.0.0.1`，先试 7001，被占用再试 7071。

只接受 `POST /api/v1/session/sync`。成功时在标准输出写一行 `session sync accepted`，不打印 token 或 Cookie。采集和禁言还没接上。
