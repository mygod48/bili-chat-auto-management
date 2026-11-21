import { adminListUrl, parseAdminList, parseRoomInfo, readBiliJson, roomInfoUrl } from './bilibili.ts'
import { readSessionCookies, type CookieRecord } from './cookies.ts'
import { isCacheFresh, permissionCacheKey } from './policy.ts'
import { decideRole } from './role.ts'
import { parseLiveRoomUrl } from './room-url.ts'
import { buildSyncPayload, postSessionSync } from './sync.ts'
import {
  emptyStatus,
  type CacheEntry,
  type GuardStatus,
  type RoomInfo,
} from './types.ts'

export interface InspectInput {
  pageUrl: string | null
  cookies: CookieRecord[]
  token: string
  force: boolean
  syncToPlugin: boolean
  now: number
  cache: CacheEntry | null
  fetchImpl: typeof fetch
}

export interface InspectResult {
  status: GuardStatus
  cacheWrite: CacheEntry | null
}

async function readJson(response: Response, label: string): Promise<unknown> {
  if (!response.ok) {
    throw new Error(`${label} HTTP ${response.status}`)
  }
  try {
    return readBiliJson(await response.text())
  } catch {
    throw new Error(`${label} 响应不是 JSON`)
  }
}

export async function inspectLiveTab(input: InspectInput): Promise<InspectResult> {
  const status = emptyStatus()
  status.pageUrl = input.pageUrl
  status.checkedAt = input.now
  const candidate = input.pageUrl ? parseLiveRoomUrl(input.pageUrl) : null
  if (!candidate) {
    status.error = input.pageUrl ? '当前标签不是 B 站直播间' : '没有活动标签'
    return { status, cacheWrite: null }
  }
  status.candidateId = candidate.candidateId

  const session = readSessionCookies(input.cookies)
  if (!session.ok) {
    status.phase = 'error'
    status.error = session.error
    return { status, cacheWrite: null }
  }
  status.loginUid = session.loginUid

  const key = permissionCacheKey(candidate.candidateId, session.loginUid)
  let room: RoomInfo
  let adminRoomIds: string[] = []
  let adminComplete = false
  let adminError: string | null = null
  let cacheWrite: CacheEntry | null = null

  const cached =
    !input.force &&
    input.cache !== null &&
    input.cache.key === key &&
    isCacheFresh(input.cache.at, input.now)
      ? input.cache
      : null

  if (cached) {
    room = cached.room
    adminRoomIds = cached.adminRoomIds
    adminComplete = cached.adminComplete
  } else {
    let infoPayload: unknown
    let adminPayload: unknown
    try {
      const infoResponse = await input.fetchImpl(roomInfoUrl(candidate.candidateId), {
        credentials: 'include',
        signal: AbortSignal.timeout(8000),
      })
      infoPayload = await readJson(infoResponse, 'get_info')
    } catch (error) {
      status.phase = 'error'
      status.error = error instanceof Error ? error.message : 'get_info 请求失败'
      return { status, cacheWrite: null }
    }
    const parsedRoom = parseRoomInfo(infoPayload)
    if (!parsedRoom.ok) {
      status.phase = 'error'
      status.error = parsedRoom.error
      return { status, cacheWrite: null }
    }
    room = parsedRoom.room
    try {
      const adminResponse = await input.fetchImpl(adminListUrl(session.loginUid), {
        credentials: 'include',
        signal: AbortSignal.timeout(8000),
      })
      adminPayload = await readJson(adminResponse, 'get_by_uid')
    } catch (error) {
      adminError = error instanceof Error ? error.message : 'get_by_uid 请求失败'
      adminRoomIds = []
      adminComplete = false
    }
    if (!adminError) {
      const parsedAdmin = parseAdminList(adminPayload)
      if (!parsedAdmin.ok) {
        adminError = parsedAdmin.error
        adminRoomIds = []
        adminComplete = false
      } else {
        adminRoomIds = parsedAdmin.roomIds
        adminComplete = parsedAdmin.complete
      }
    }
    if (!adminError && adminComplete) {
      cacheWrite = {
        key,
        at: input.now,
        loginUid: session.loginUid,
        candidateId: candidate.candidateId,
        room,
        adminRoomIds,
        adminComplete,
      }
    }
  }

  status.roomId = room.roomId
  status.shortId = room.shortId
  status.anchorUid = room.anchorUid
  const decision = decideRole({
    loginUid: session.loginUid,
    anchorUid: room.anchorUid,
    roomId: room.roomId,
    candidateId: candidate.candidateId,
    adminRoomIds,
    adminComplete,
    adminError,
  })
  if (!decision.ok) {
    status.phase = 'error'
    status.error = decision.error
    if (input.syncToPlugin) {
      status.sync = {
        state: 'skipped',
        port: null,
        error: '权限未确认，未同步',
        reason: null,
        at: input.now,
      }
    }
    return { status, cacheWrite: null }
  }

  status.phase = 'ready'
  status.role = decision.role
  status.basis = decision.basis
  if (!input.syncToPlugin) return { status, cacheWrite }
  const sync = await postSessionSync({
    payload: buildSyncPayload({
      cookies: session.cookies,
      roomId: room.roomId,
      anchorUid: room.anchorUid,
      loginUid: session.loginUid,
      now: input.now,
    }),
    token: input.token,
    now: input.now,
    fetchImpl: input.fetchImpl,
  })
  status.sync = sync
  return { status, cacheWrite }
}
