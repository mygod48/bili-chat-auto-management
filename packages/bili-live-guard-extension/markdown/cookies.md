# cookies

从 `chrome.cookies.getAll` 的结果里取出 `SESSDATA`、`bili_jct`、`DedeUserID`。

三者缺一就不同步。`DedeUserID` 必须是十进制数字，这个数字是 `login_uid`。同名 Cookie 有多条时用第一条非空值。这里不解码、不打印 Cookie 值。
