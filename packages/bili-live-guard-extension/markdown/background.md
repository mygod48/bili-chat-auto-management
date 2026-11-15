# background

Manifest V3 service worker。它把 Chrome 事件接进 `inspectLiveTab`。

身份检查发生在安装、浏览器启动、活动标签进入直播间，以及 `SESSDATA` 新增或变更。这些路径不向 DSH 发同步。标签事件按 tab 去抖 800 毫秒。Cookie 事件先清掉权限缓存，再节流 2 秒。`sync-now` 才强制重查，并用当前 `bili_jct` 作为插件 token。

Cookie 用 `chrome.cookies.getAll({ domain: '.bilibili.com' })` 读取。状态写入 `chrome.storage.session`。异常只把 message 交回 popup，不打印 Cookie。
