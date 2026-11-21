import { biliId, isPositiveId, parseBiliJson, type SyncPayload } from 'bili-live-guard-typings'

export type { SyncPayload }

export interface SyncResponse {
  status: number
  body: { ok: boolean; message: string }
}

export function parseSync(
  headerToken: string | undefined,
  rawBody: string,
): SyncResponse & { session: SyncPayload | null } {
  let parsed: unknown
  try {
    parsed = parseBiliJson(rawBody)
  } catch {
    return { status: 400, body: { ok: false, message: 'invalid json' }, session: null }
  }
  if (typeof parsed !== 'object' || parsed === null) {
    return { status: 400, body: { ok: false, message: 'invalid json' }, session: null }
  }
  const record = parsed as {
    cookies?: { SESSDATA?: unknown; bili_jct?: unknown; DedeUserID?: unknown }
    room_id?: unknown
    anchor_uid?: unknown
    login_uid?: unknown
    source?: unknown
    ts?: unknown
  }
  const csrf = record.cookies?.bili_jct
  if (typeof csrf !== 'string' || csrf === '' || headerToken !== csrf) {
    return { status: 401, body: { ok: false, message: 'token mismatch' }, session: null }
  }
  const roomId = biliId(record.room_id)
  const loginUid = biliId(record.login_uid)
  if (!isPositiveId(roomId) || !isPositiveId(loginUid)) {
    return { status: 400, body: { ok: false, message: 'missing room' }, session: null }
  }
  return {
    status: 200,
    body: { ok: true, message: 'synced' },
    session: {
      cookies: {
        SESSDATA: typeof record.cookies?.SESSDATA === 'string' ? record.cookies.SESSDATA : '',
        bili_jct: csrf,
        DedeUserID: typeof record.cookies?.DedeUserID === 'string' ? record.cookies.DedeUserID : '',
      },
      room_id: roomId,
      anchor_uid: biliId(record.anchor_uid),
      login_uid: loginUid,
      source: typeof record.source === 'string' ? record.source : '',
      ts: typeof record.ts === 'number' ? record.ts : 0,
    },
  }
}

export function evaluateSync(headerToken: string | undefined, rawBody: string): SyncResponse {
  const parsed = parseSync(headerToken, rawBody)
  return { status: parsed.status, body: parsed.body }
}

export function authorizeHeader(headerToken: string | undefined, csrf: string): boolean {
  return csrf !== '' && headerToken === csrf
}
