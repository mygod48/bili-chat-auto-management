import type { RoomPage, RoomTab, SpotCheckResponse, StatsPayload } from './types.ts'

async function readJson<T>(response: Response): Promise<T> {
  return (await response.json()) as T
}

function withInstance(url: string, instanceId: string): string {
  if (instanceId === '') return url
  const join = url.includes('?') ? '&' : '?'
  return `${url}${join}instance=${encodeURIComponent(instanceId)}`
}

export function fetchInstances(): Promise<RoomTab[]> {
  return fetch('/api/v1/instances')
    .then((response) => readJson<{ instances?: RoomTab[] }>(response))
    .then((body) => body.instances ?? [])
}

export function fetchStats(instanceId: string): Promise<StatsPayload> {
  return fetch(withInstance('/api/v1/stats', instanceId)).then((response) => readJson<StatsPayload>(response))
}

export function fetchRoomPage(page: number, instanceId: string): Promise<RoomPage> {
  return fetch(withInstance(`/api/v1/room-bans?page=${page}`, instanceId)).then((response) => readJson<RoomPage>(response))
}

export function fetchRoomScan(page: number, query: string, signal: AbortSignal, instanceId: string): Promise<RoomPage> {
  const url = withInstance(`/api/v1/room-bans?scan=1&page=${page}&q=${encodeURIComponent(query)}`, instanceId)
  return fetch(url, { signal }).then((response) => readJson<RoomPage>(response))
}

export function postAlertAct(
  instanceId: string,
  msgIds: string[],
  op: 'ban' | 'ignore',
  hours: number,
  draft = true,
): Promise<{ ok: boolean; message: string; draft: string; appliedIds: string[] }> {
  return fetch('/api/v1/alerts/act', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ instance: instanceId, msgIds, op, hours, draft }),
  }).then((response) => readJson<{ ok?: boolean; message?: string; draft?: string; appliedIds?: unknown }>(response))
    .then((body) => ({
      ok: body.ok === true,
      message: body.message ?? '',
      draft: body.draft ?? '',
      appliedIds: Array.isArray(body.appliedIds) ? body.appliedIds.filter((id): id is string => typeof id === 'string') : [],
    }))
}

export function postAlertPolicy(instanceId: string, msgIds: string[], section: 'BANNED' | 'IGNORE', line: string): Promise<boolean> {
  return fetch('/api/v1/alerts/policy', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ instance: instanceId, msgIds, section, line }),
  }).then((response) => response.ok)
}

export function postDraft(instanceId: string, section: 'BANNED' | 'IGNORE', text: string): Promise<{ ok: boolean; draft: string }> {
  return fetch('/api/v1/alerts/draft', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ instance: instanceId, section, text }),
  }).then((response) => readJson<{ ok?: boolean; draft?: string }>(response))
    .then((body) => ({ ok: body.ok === true, draft: body.draft ?? '' }))
}

export function postBan(
  instanceId: string,
  uid: string,
  uname: string,
  text: string,
  hours: number,
): Promise<{ ok: boolean; message: string; draft: string }> {
  return fetch('/api/v1/bans/ban', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ instance: instanceId, uid, uname, text, hours }),
  }).then((response) => readJson<{ ok?: boolean; message?: string; draft?: string }>(response))
    .then((body) => ({
      ok: body.ok === true,
      message: body.message ?? '',
      draft: body.draft ?? '',
    }))
}

export function postUnban(instanceId: string, uid: string, text: string): Promise<{ ok: boolean; message: string; draft: string }> {
  return fetch('/api/v1/bans/unban', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ instance: instanceId, uid, text }),
  }).then((response) => readJson<{ ok?: boolean; message?: string; draft?: string }>(response))
    .then((body) => ({ ok: body.ok === true, message: body.message ?? '', draft: body.draft ?? '' }))
}

export function postRuntime(action: string, instanceId: string): Promise<void> {
  return fetch('/api/v1/runtime', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ action, instance: instanceId }),
  }).then(() => undefined)
}

export function postSpotCheck(instanceId: string, count: number): Promise<SpotCheckResponse> {
  return fetch('/api/v1/spot-check', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ instance: instanceId, count }),
  }).then((response) =>
    readJson<{
      ok?: boolean
      message?: string
      rows?: SpotCheckResponse['rows']
      usage?: SpotCheckResponse['usage']
      costCny?: number | null
      peak?: boolean
      sampled?: number
    }>(response),
  ).then((body) => ({
    ok: body.ok === true,
    message: body.message ?? '',
    rows: Array.isArray(body.rows) ? body.rows : [],
    usage: body.usage && typeof body.usage.totalTokens === 'number' ? body.usage : null,
    costCny: typeof body.costCny === 'number' ? body.costCny : null,
    peak: body.peak === true,
    sampled: typeof body.sampled === 'number' ? body.sampled : 0,
  }))
}

export function postAdmin(
  command: string,
  history: Array<{ role: 'user' | 'assistant'; content: string }>,
  instanceId: string,
): Promise<{ reply?: string }> {
  return fetch('/api/v1/admin', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ command, history, instance: instanceId }),
  }).then((response) => readJson<{ reply?: string }>(response))
}
