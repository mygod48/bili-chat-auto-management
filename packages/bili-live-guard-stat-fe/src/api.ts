import type { RoomPage, StatsPayload } from './types.ts'

async function readJson<T>(response: Response): Promise<T> {
  return (await response.json()) as T
}

export function fetchStats(): Promise<StatsPayload> {
  return fetch('/api/v1/stats').then((response) => readJson<StatsPayload>(response))
}

export function fetchRoomPage(page: number): Promise<RoomPage> {
  return fetch(`/api/v1/room-bans?page=${page}`).then((response) => readJson<RoomPage>(response))
}

export function fetchRoomScan(page: number, query: string, signal: AbortSignal): Promise<RoomPage> {
  const url = `/api/v1/room-bans?scan=1&page=${page}&q=${encodeURIComponent(query)}`
  return fetch(url, { signal }).then((response) => readJson<RoomPage>(response))
}

export function postRuntime(action: string): Promise<void> {
  return fetch('/api/v1/runtime', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ action }),
  }).then(() => undefined)
}

export function postAdmin(
  command: string,
  history: Array<{ role: 'user' | 'assistant'; content: string }>,
): Promise<{ reply?: string }> {
  return fetch('/api/v1/admin', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ command, history }),
  }).then((response) => readJson<{ reply?: string }>(response))
}
