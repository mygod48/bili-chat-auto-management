export type Phase = 'idle' | 'armed' | 'degraded' | 'circuitOpen'
export type BanClass = 'ok' | 'login' | 'csrf' | 'permission' | 'rate' | 'ignored' | 'unknown'

export interface GovSnapshot {
  phase: Phase
  failMinuteStreak: number
  minuteIndex: number
  sent: number
  successes: number
  failures: number
  pausedMinute: number | null
  selfCheckAt: number
  selfCheckOk: boolean
}

export interface GateInput {
  autoBan: boolean
  banHour: number
  limit: number
  minuteIndex: number
  verdict: 'BANNED' | 'FLAGGED' | 'APPROVED'
  confidence: 'HIGH' | 'MEDIUM' | 'LOW'
  source: string
  category: string
  whitelisted: boolean
  selfCheckOk: boolean
  confirmedSpam?: boolean
}

export type AttemptStatus =
  | 'skip'
  | 'blocked_permanent'
  | 'suppressed'
  | 'circuit'
  | 'rate_limited'
  | 'self_check'
  | 'send'

export function emptyGov(nowMs = 0): GovSnapshot {
  return {
    phase: 'idle',
    failMinuteStreak: 0,
    minuteIndex: minuteOf(nowMs),
    sent: 0,
    successes: 0,
    failures: 0,
    pausedMinute: null,
    selfCheckAt: 0,
    selfCheckOk: false,
  }
}

export function minuteOf(nowMs: number): number {
  return Math.floor(nowMs / 60_000)
}

export function effectiveBanEnabled(snapshot: GovSnapshot): boolean {
  return snapshot.phase === 'armed'
}

export function isExecutable(input: Pick<GateInput, 'verdict' | 'confidence' | 'source' | 'category' | 'whitelisted'>): boolean {
  if (input.whitelisted) return false
  if (input.verdict !== 'BANNED' || input.confidence !== 'HIGH') return false
  if (input.source === 'model' || input.source === 'spam_review') return true
  return input.source === 'local_rule' && input.category === 'spam'
}

function closeMinute(snapshot: GovSnapshot): GovSnapshot {
  if (snapshot.sent <= 0) {
    return { ...snapshot, sent: 0, successes: 0, failures: 0 }
  }
  let streak = snapshot.failMinuteStreak
  let phase = snapshot.phase
  if (snapshot.failures > 0 && snapshot.successes === 0) {
    streak += 1
    if (streak >= 2) phase = 'circuitOpen'
  } else if (snapshot.successes > 0) {
    streak = 0
  }
  return { ...snapshot, failMinuteStreak: streak, phase, sent: 0, successes: 0, failures: 0 }
}

export function rollToMinute(snapshot: GovSnapshot, minuteIndex: number): GovSnapshot {
  if (minuteIndex <= snapshot.minuteIndex) return snapshot
  const closed = closeMinute(snapshot)
  const paused = closed.pausedMinute !== null && closed.pausedMinute >= minuteIndex ? closed.pausedMinute : null
  return { ...closed, minuteIndex, pausedMinute: paused }
}

export function decideAttempt(snapshot: GovSnapshot, input: GateInput): { send: boolean; status: AttemptStatus } {
  const current = rollToMinute(snapshot, input.minuteIndex)
  if (!isExecutable(input)) return { send: false, status: 'skip' }
  if (!input.autoBan) return { send: false, status: 'skip' }
  if (input.banHour !== 0) return { send: false, status: 'blocked_permanent' }
  if (current.phase === 'circuitOpen') return { send: false, status: 'circuit' }
  if (!input.confirmedSpam && current.phase !== 'armed') return { send: false, status: 'suppressed' }
  if (current.pausedMinute === input.minuteIndex || current.sent >= input.limit) {
    return { send: false, status: 'rate_limited' }
  }
  if (!input.selfCheckOk) return { send: false, status: 'self_check' }
  return { send: true, status: 'send' }
}

export function noteOutbound(snapshot: GovSnapshot, kind: BanClass, minuteIndex: number): GovSnapshot {
  const current = rollToMinute(snapshot, minuteIndex)
  const next: GovSnapshot = {
    ...current,
    sent: current.sent + 1,
    successes: current.successes,
    failures: current.failures,
  }
  if (kind === 'ok') next.successes += 1
  else if (kind === 'ignored') {
    /* outbound, but not a failure cycle */
  } else {
    next.failures += 1
    if (kind === 'login' || kind === 'csrf') next.phase = 'degraded'
    if (kind === 'permission') next.phase = 'circuitOpen'
    if (kind === 'rate' || kind === 'unknown') next.pausedMinute = minuteIndex
  }
  return next
}

export function arm(snapshot: GovSnapshot): { snapshot: GovSnapshot; ok: boolean } {
  if (snapshot.phase === 'circuitOpen') return { snapshot, ok: false }
  return { snapshot: { ...snapshot, phase: 'armed' }, ok: true }
}

export function disarm(snapshot: GovSnapshot): GovSnapshot {
  if (snapshot.phase === 'circuitOpen') return snapshot
  return { ...snapshot, phase: 'idle' }
}

export function resetCircuit(snapshot: GovSnapshot): GovSnapshot {
  return {
    ...snapshot,
    phase: 'idle',
    failMinuteStreak: 0,
    pausedMinute: null,
    failures: 0,
    selfCheckAt: 0,
    selfCheckOk: false,
  }
}

export function quotaRemaining(snapshot: GovSnapshot, limit: number, minuteIndex: number): number {
  const current = rollToMinute(snapshot, minuteIndex)
  return Math.max(0, limit - current.sent)
}
