export interface SyncResponse {
  status: number
  body: { ok: boolean; message: string }
}

export interface SyncPayload {
  cookies: { SESSDATA: string; bili_jct: string; DedeUserID: string }
  room_id: number
  anchor_uid: number
  login_uid: number
  source: string
  ts: number
}

export function parseSync(
  headerToken: string | undefined,
  rawBody: string,
): SyncResponse & { session: SyncPayload | null } {
  let parsed: unknown
  try {
    parsed = JSON.parse(rawBody)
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
  if (typeof record.room_id !== 'number' || typeof record.login_uid !== 'number') {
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
      room_id: record.room_id,
      anchor_uid: typeof record.anchor_uid === 'number' ? record.anchor_uid : 0,
      login_uid: record.login_uid,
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
