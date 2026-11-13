# options

选项页用 React 渲染，挂在 `options.html` 的 `#root`。可以手填一个备用 token，保存在 `chrome.storage.local`。

「立即同步」不读这个输入。它从浏览器 Cookie 的 `bili_jct` 取值，复制到剪贴板，并作为 `X-Plugin-Token` 发给 DSH。同步成功后，background 会把这次的 `bili_jct` 写回 `pluginToken`。

这个页面不发网络请求，也不显示 Cookie 内容。
