import { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { TOKEN_STORAGE_KEY } from './types.ts'

function Options() {
  const [token, setToken] = useState('')
  const [show, setShow] = useState(false)
  const [message, setMessage] = useState('')

  useEffect(() => {
    void chrome.storage.local.get(TOKEN_STORAGE_KEY).then((stored) => {
      const value = stored[TOKEN_STORAGE_KEY]
      if (typeof value === 'string') setToken(value)
    })
  }, [])

  function save(): void {
    const next = token.trim()
    void chrome.storage.local.set({ [TOKEN_STORAGE_KEY]: next }).then(() => {
      setMessage(next === '' ? '已清空 token。同步会一直跳过，直到重新填写。' : '已保存。回到直播间标签页后点「立即同步」。')
    })
  }

  return (
    <main>
      <p className="eyebrow">本机审核</p>
      <h1>插件 token</h1>
      <p className="lede">
        点弹窗里的「立即同步」时，扩展会从浏览器 Cookie 读取 <code>bili_jct</code>，把它当作插件 token 复制到剪贴板，并送给本机 DSH。这里的输入只是备用，不会覆盖这次点击读到的 Cookie。
      </p>
      <label htmlFor="token">X-Plugin-Token</label>
      <input
        id="token"
        type={show ? 'text' : 'password'}
        autoComplete="off"
        spellCheck={false}
        value={token}
        onChange={(event) => setToken(event.target.value)}
      />
      <label className="check">
        <input type="checkbox" checked={show} onChange={(event) => setShow(event.target.checked)} /> 显示 token
      </label>
      <div className="actions">
        <button type="button" onClick={save}>
          保存
        </button>
      </div>
      <p className="copy" role="status">
        {message}
      </p>
    </main>
  )
}

const root = document.getElementById('root')
if (root) createRoot(root).render(<Options />)
