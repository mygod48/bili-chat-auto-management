import type { GuardConfig } from '../dsh/config.ts'

export interface StatsPayload {
  port: number | null
  ready: boolean
  overview: {
    roomId: string
    anchorUid: string
    executionUid: string | null
    liveKey: string
    phase: string
    effectiveBanEnabled: boolean
    autoBanEnabled: boolean
    banPermission: 'unknown' | 'checking' | 'ok' | 'denied'
    queueDepth: number
    collector: string
    collectorLabel: string
    danmuEnabled: boolean
    rawCount: number
    verdictCount: number
    suppressedCount: number
    sentCount: number
    quotaRemaining: number
    quotaLimit: number
    roomConflict: { extensionRoom: string; lookedUp: string } | null
    liveState: 'unknown' | 'on' | 'off'
    apiConnected: boolean
    model: string
    danmuPerMin: number
    sessionBanCount: number
    runTokens: number
    runStartedAt: number
    runCostCny: number
    runCacheHitTokens: number
    runPromptTokens: number
    runCalls: number
    roomBanTick: number
    roomBanComplete: boolean
    reconnectAt: number | null
  }
  bansSession: Array<{ createdAt: number; uid: string; uname: string; text: string; reason: string; msgId: string; prior: Array<{ uid: string; uname: string; text: string; ts: number }> }>
  bansRoom: Array<{ createdAt: number; uid: string; uname: string; text: string; reason: string; msgId: string; prior: Array<{ uid: string; uname: string; text: string; ts: number }> }>
  alertDanmu: Array<{ ts: number; uid: string; uname: string; text: string; verdict: string; confidence: string; reason: string; msgId: string; aiOpinion: string; prior: Array<{ uid: string; uname: string; text: string; ts: number }> }>
  handledDanmu: Array<{
    ts: number
    uid: string
    uname: string
    text: string
    verdict: string
    confidence: string
    reason: string
    msgId: string
    prior: Array<{ uid: string; uname: string; text: string; ts: number }>
    handling: string
    handlingResult: string
    handlingLabel: string
    resultLabel: string
    aiOpinion: string
  }>
  config: GuardConfig
  alerts: Array<{ id: number; level: string; code: string; message: string; createdAt: number }>
  removedHighUsers: Array<{ uid: string; removedHigh: number; verdicts: number }>
  ratioUsers: Array<{ uid: string; ratio: number; messages: number; flagged: number }>
  verdicts: Array<{
    id: number
    liveKey: string
    uid: string
    verdict: string
    confidence: string
    category: string
    source: string
    reason: string
    msgIds: string
    createdAt: number
  }>
  pending: { loginUid: string; roomId: string; anchorUid: string } | null
  logs: string[]
  recentDanmu: Array<{ uid: string; uname: string; text: string; ts: number; medalLevel?: number }>
  danmuDropped: number
}

