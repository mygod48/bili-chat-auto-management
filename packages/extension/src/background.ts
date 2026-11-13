import { inspectLiveTab } from './inspect.ts'
import {
  cookieChangeShouldSync,
  permissionCacheKey,
  shouldThrottle,
  tabActivationShouldInspect,
  tabUpdateShouldInspect,
} from './policy.ts'
import { parseLiveRoomUrl } from './room-url.ts'
import {
  CACHE_STORAGE_KEY,
  COOKIE_THROTTLE_MS,
  STATUS_STORAGE_KEY,
  TAB_DEBOUNCE_MS,
  TOKEN_STORAGE_KEY,
  type CacheEntry,
  type ExtensionMessage,
  type GuardStatus,
} from './types.ts'

const timers = new Map<number, ReturnType<typeof setTimeout>>()
let lastCookieAt: number | null = null

async function readToken(): Promise<string> {
  const stored = await chrome.storage.local.get(TOKEN_STORAGE_KEY)
  const value = stored[TOKEN_STORAGE_KEY]
  return typeof value === 'string' ? value : ''
}

async function readCache(key: string): Promise<CacheEntry | null> {
  const stored = await chrome.storage.session.get(CACHE_STORAGE_KEY)
  const map = stored[CACHE_STORAGE_KEY]
  if (typeof map !== 'object' || map === null) return null
  const entry = (map as Record<string, CacheEntry>)[key]
  return entry ?? null
}

async function writeCache(entry: CacheEntry | null): Promise<void> {
  if (!entry) return
  const stored = await chrome.storage.session.get(CACHE_STORAGE_KEY)
  const current = stored[CACHE_STORAGE_KEY]
  const map =
    typeof current === 'object' && current !== null
      ? { ...(current as Record<string, CacheEntry>) }
      : {}
  map[entry.key] = entry
  await chrome.storage.session.set({ [CACHE_STORAGE_KEY]: map })
}

async function clearCache(): Promise<void> {
  await chrome.storage.session.set({ [CACHE_STORAGE_KEY]: {} })
}

async function activeTab(): Promise<chrome.tabs.Tab | undefined> {
  const focused = await chrome.tabs.query({ active: true, lastFocusedWindow: true })
  if (focused[0]) return focused[0]
  const current = await chrome.tabs.query({ active: true, currentWindow: true })
  return current[0]
}

async function runInspect(options: { force: boolean; syncToPlugin: boolean }): Promise<GuardStatus> {
  const tab = await activeTab()
  const cookies = await chrome.cookies.getAll({ domain: '.bilibili.com' })
  const cookieToken = cookies.find((cookie) => cookie.name === 'bili_jct' && cookie.value.trim() !== '')?.value ?? ''
  const token = options.syncToPlugin ? cookieToken : await readToken()
  if (options.syncToPlugin && cookieToken !== '') {
    await chrome.storage.local.set({ [TOKEN_STORAGE_KEY]: cookieToken })
  }
  const now = Date.now()
  const pageUrl = tab?.url ?? null
  let cache: CacheEntry | null = null
  const candidate = pageUrl ? parseLiveRoomUrl(pageUrl) : null
  const login = cookies.find((cookie) => cookie.name === 'DedeUserID')?.value
  if (!options.force && candidate && login && /^\d+$/.test(login)) {
    cache = await readCache(permissionCacheKey(candidate.candidateId, Number(login)))
  }
  const result = await inspectLiveTab({
    pageUrl,
    cookies,
    token,
    force: options.force,
    syncToPlugin: options.syncToPlugin,
    now,
    cache: options.force ? null : cache,
    fetchImpl: globalThis.fetch.bind(globalThis),
  })
  if (result.cacheWrite) await writeCache(result.cacheWrite)
  await chrome.storage.session.set({ [STATUS_STORAGE_KEY]: result.status })
  return result.status
}

function schedule(tabId: number): void {
  const existing = timers.get(tabId)
  if (existing !== undefined) clearTimeout(existing)
  const timer = setTimeout(() => {
    timers.delete(tabId)
    void runInspect({ force: false, syncToPlugin: false }).catch((error: unknown) => {
      console.error(error instanceof Error ? error.message : 'inspect failed')
    })
  }, TAB_DEBOUNCE_MS)
  timers.set(tabId, timer)
}

chrome.runtime.onInstalled.addListener(() => {
  void runInspect({ force: false, syncToPlugin: false })
})

chrome.runtime.onStartup.addListener(() => {
  void runInspect({ force: false, syncToPlugin: false })
})

chrome.cookies.onChanged.addListener((change) => {
  if (
    !cookieChangeShouldSync({
      name: change.cookie.name,
      domain: change.cookie.domain,
      removed: change.removed,
    })
  ) {
    return
  }
  const now = Date.now()
  if (shouldThrottle(lastCookieAt, now, COOKIE_THROTTLE_MS)) return
  lastCookieAt = now
  void clearCache().then(() => runInspect({ force: false, syncToPlugin: false }))
})

chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (!tabUpdateShouldInspect({ active: tab.active, status: changeInfo.status, url: tab.url })) return
  schedule(tabId)
})

chrome.tabs.onActivated.addListener((info) => {
  void chrome.tabs.get(info.tabId).then((tab) => {
    if (!tabActivationShouldInspect({ url: tab.url })) return
    schedule(info.tabId)
  })
})

chrome.runtime.onMessage.addListener((message: ExtensionMessage, _sender, sendResponse) => {
  if (message?.type !== 'get-status' && message?.type !== 'sync-now') return false
  void runInspect({ force: message.type === 'sync-now', syncToPlugin: message.type === 'sync-now' })
    .then((status) => sendResponse(status))
    .catch((error: unknown) => {
      sendResponse({
        phase: 'error',
        error: error instanceof Error ? error.message : '内部错误',
      })
    })
  return true
})
