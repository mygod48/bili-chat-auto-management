export function messageDate(ts: number): Date {
  return new Date(ts > 10_000_000_000 ? ts : ts * 1000)
}

export function plainId(value: number): string {
  return value > 0 ? String(value) : '—'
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
