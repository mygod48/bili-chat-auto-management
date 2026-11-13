# room-url

从标签页 URL 取出直播间入口号。入口号可能是短号，不能当作真实 `room_id`。

接受 `https://live.bilibili.com/<数字>`、`/h5/<数字>`、`/blanc/<数字>`，允许结尾斜杠、query 和 hash。拒绝 http、其他主机、前导零、以及数字后面还有路径的地址。

输出的 `candidateId` 交给 `get_info`。真实房间号只来自那个接口。
