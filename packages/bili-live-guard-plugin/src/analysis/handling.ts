import type { BanDuration } from './ban.ts'

export function handlingResultOf(duration: BanDuration): string {
  if (duration.kind === 'permanent') return 'permanent'
  if (duration.kind === 'hours') return `hours:${Math.min(720, Math.max(1, Math.floor(duration.hours)))}`
  return 'session'
}

export function handlingModeLabel(mode: string): string {
  return mode === 'auto' ? '自动处理' : '手动处理'
}

export function handlingResultLabel(result: string): string {
  if (result === 'session') return '本场封禁'
  if (result === 'permanent') return '永久封禁'
  if (result === 'ignore') return '忽略'
  const hours = /^hours:(\d+)$/.exec(result)
  if (!hours) return ''
  const value = Number(hours[1])
  if (!Number.isFinite(value) || value <= 0) return ''
  if (value % 24 === 0) return `封禁${value / 24}天`
  return `封禁${value}小时`
}
