import { COOKIE_THROTTLE_MS, PERMISSION_CACHE_MS } from './types.ts'
import { parseLiveRoomUrl } from './room-url.ts'

export function permissionCacheKey(candidateId: string, loginUid: string): string {
  return `${candidateId}:${loginUid}`
}

export function isCacheFresh(storedAt: number, now: number, ttl = PERMISSION_CACHE_MS): boolean {
  return now >= storedAt && now - storedAt < ttl
}

export function shouldThrottle(lastAt: number | null, now: number, interval = COOKIE_THROTTLE_MS): boolean {
  return lastAt !== null && now >= lastAt && now - lastAt < interval
}

export function cookieChangeShouldSync(change: {
  name: string
  domain: string
  removed: boolean
}): boolean {
  if (change.removed) return false
  if (change.name !== 'SESSDATA') return false
  return change.domain === 'bilibili.com' || change.domain.endsWith('.bilibili.com')
}

export function tabUpdateShouldInspect(tab: {
  active?: boolean
  status?: string
  url?: string
}): boolean {
  if (tab.active !== true) return false
  if (tab.status !== 'complete') return false
  return parseLiveRoomUrl(tab.url ?? '') !== null
}

export function tabActivationShouldInspect(tab: { url?: string }): boolean {
  return parseLiveRoomUrl(tab.url ?? '') !== null
}
