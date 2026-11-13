export interface SyncResponse {
  status: number
  body: { ok: boolean; message: string }
}

export function evaluateSync(headerToken: string | undefined, rawBody: string): SyncResponse {
  let parsed: unknown
  try {
    parsed = JSON.parse(rawBody)
  } catch {
    return { status: 400, body: { ok: false, message: 'invalid json' } }
  }
  if (typeof parsed !== 'object' || parsed === null) {
    return { status: 400, body: { ok: false, message: 'invalid json' } }
  }
  const record = parsed as {
    cookies?: { bili_jct?: unknown }
    room_id?: unknown
    login_uid?: unknown
  }
  const csrf = record.cookies?.bili_jct
  if (typeof csrf !== 'string' || csrf === '' || headerToken !== csrf) {
    return { status: 401, body: { ok: false, message: 'token mismatch' } }
  }
  if (typeof record.room_id !== 'number' || typeof record.login_uid !== 'number') {
    return { status: 400, body: { ok: false, message: 'missing room' } }
  }
  return { status: 200, body: { ok: true, message: 'synced' } }
}
