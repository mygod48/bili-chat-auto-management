import { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { syncNotice } from './sync.ts'
import type { ExtensionMessage, GuardStatus, Role } from './types.ts'

const ROLE_LABEL: Record<Role, string> = {
  anchor: '主播',
  admin: '房管',
  none: '无管理权限',
}

function dash(value: string | null): string {
  return value !== null && /^[1-9]\d*$/.test(value) ? value : '—'
}

function syncText(status: GuardStatus | null): string {
  if (!status) return '尚未同步。'
  if (status.sync.state === 'ok') return `已同步到 127.0.0.1:${String(status.sync.port)}`
  if (status.sync.error) return status.sync.error
  return '尚未同步。'
}

function Popup() {
  const [status, setStatus] = useState<GuardStatus | null>(null)
  const [banner, setBanner] = useState<string | null>(null)
  const [notice, setNotice] = useState<{ text: string; tone: 'ok' | 'bad' } | null>(null)
  const [busy, setBusy] = useState(true)

  async function refresh(message: ExtensionMessage): Promise<void> {
    setBusy(true)
    try {
      const next = (await chrome.runtime.sendMessage(message)) as GuardStatus
      setStatus(next)
      setBanner(next.phase === 'error' && next.error ? next.error : null)
    } catch (error) {
      setBanner(error instanceof Error ? error.message : '无法读取扩展状态')
    } finally {
      setBusy(false)
    }
  }

  useEffect(() => {
    void refresh({ type: 'get-status' })
  }, [])

  async function syncNow(): Promise<void> {
    setBusy(true)
    const cookies = await chrome.cookies.getAll({ domain: '.bilibili.com' })
    const token = cookies.find((cookie) => cookie.name === 'bili_jct' && cookie.value.trim() !== '')?.value ?? ''
    let copied = false
    if (token !== '') {
      try {
        await navigator.clipboard.writeText(token)
        copied = true
      } catch {
        copied = false
      }
    }
    try {
      const next = (await chrome.runtime.sendMessage({ type: 'sync-now' })) as GuardStatus
      setStatus(next)
      setBanner(next.phase === 'error' && next.error ? next.error : null)
      const text = syncNotice({ sync: next.sync, copied })
      if (text) setNotice({ text, tone: next.sync.state === 'ok' && copied ? 'ok' : 'bad' })
      else if (next.sync.state === 'error' || next.sync.state === 'skipped') {
        setNotice({ text: next.sync.error ?? '同步没有完成', tone: 'bad' })
      }
    } catch (error) {
      setNotice({ text: error instanceof Error ? error.message : 'DSH服务没有响应', tone: 'bad' })
    } finally {
      setBusy(false)
    }
  }

  const role = status?.role ?? null
  return (
    <>
      <header>
        <p className="eyebrow">本机审核</p>
        <h1>直播弹幕审核</h1>
        <p className="lede">扩展只同步登录态和身份。禁言由本机服务决定，默认关闭。</p>
      </header>
      {banner ? <p className="banner">{banner}</p> : null}
      {notice ? (
        <p className={`notice ${notice.tone}`} role="status">
          {notice.text}
        </p>
      ) : null}
      <dl className="facts">
        <div>
          <dt>真实 room_id</dt>
          <dd>{dash(status?.roomId ?? null)}</dd>
        </div>
        <div>
          <dt>链接入口号</dt>
          <dd>{dash(status?.candidateId ?? null)}</dd>
        </div>
        <div>
          <dt>当前身份</dt>
          <dd className={role ? `role-${role}` : ''}>{role ? ROLE_LABEL[role] : '—'}</dd>
        </div>
        <div>
          <dt>登录 UID</dt>
          <dd>{dash(status?.loginUid ?? null)}</dd>
        </div>
        <div>
          <dt>主播 UID</dt>
          <dd>{dash(status?.anchorUid ?? null)}</dd>
        </div>
      </dl>
      <section>
        <h2>判定依据</h2>
        <p className="copy">{status?.basis ?? status?.error ?? '打开一个 B 站直播间后会自动检查。'}</p>
      </section>
      <section>
        <h2>同步</h2>
        <p className="copy">{syncText(status)}</p>
      </section>
      <div className="actions">
        <button type="button" disabled={busy} onClick={() => void syncNow()}>
          立即同步
        </button>
        <button type="button" className="ghost" onClick={() => void chrome.runtime.openOptionsPage()}>
          选项
        </button>
      </div>
    </>
  )
}

const root = document.getElementById('root')
if (root) createRoot(root).render(<Popup />)
