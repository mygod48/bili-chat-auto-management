export function aroundDanmu<T extends { uid: string }>(
  rows: readonly T[],
  index: number,
  limit = 10,
): Array<{ row: T; current: boolean }> {
  if (!Number.isInteger(index) || index < 0 || index >= rows.length) return []
  const span = Math.max(1, Math.floor(limit))
  const uid = rows[index]?.uid ?? ''
  const own: number[] = []
  for (let cursor = 0; cursor < rows.length; cursor += 1) {
    if (rows[cursor]?.uid === uid) own.push(cursor)
  }
  const at = own.indexOf(index)
  if (at < 0) return []
  let start = Math.max(0, at - Math.floor((span - 1) / 2))
  let end = Math.min(own.length, start + span)
  start = Math.max(0, end - span)
  return own.slice(start, end).map((rowIndex) => ({
    row: rows[rowIndex] as T,
    current: rowIndex === index,
  }))
}

export function reconnectWaitSeconds(reconnectAt: number | null | undefined, nowMs: number): number | null {
  if (reconnectAt == null || !Number.isFinite(reconnectAt) || !Number.isFinite(nowMs)) return null
  return Math.max(0, Math.ceil((reconnectAt - nowMs) / 1000))
}

export function messageDate(ts: number): Date {
  return new Date(ts > 10_000_000_000 ? ts : ts * 1000)
}

export function plainId(value: string | number): string {
  const text = String(value ?? '').trim()
  return /^[1-9]\d*$/.test(text) ? text : '—'
}

export function roomTabLabel(presetName: string, anchorName: string, roomId: string | number): string {
  const name = anchorName.trim() || '未知主播'
  const room = plainId(roomId)
  return `[${presetName}](${name} ${room})`
}

export function tabNeedsWarning(selected: boolean, attentionId: number, seenId: number): boolean {
  return !selected && attentionId > seenId
}

export function liveLabel(state: 'unknown' | 'on' | 'off'): string {
  if (state === 'on') return '开播中'
  if (state === 'off') return '未开播'
  return '未知'
}

export function logFileName(now: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0')
  return `服务端日志-${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}.txt`
}
