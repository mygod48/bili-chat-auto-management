import type { GuardConfig } from '../dsh/config.ts'

export interface StatsPayload {
  port: number | null
  ready: boolean
  overview: {
    roomId: number
    anchorUid: number
    executionUid: number | null
    liveKey: string
    phase: string
    effectiveBanEnabled: boolean
    autoBanEnabled: boolean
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
    roomConflict: { extensionRoom: number; lookedUp: number } | null
    liveState: 'unknown' | 'on' | 'off'
    apiConnected: boolean
    danmuPerMin: number
    sessionBanCount: number
    roomBanTick: number
    roomBanComplete: boolean
  }
  bansSession: Array<{ createdAt: number; uid: number; uname: string; text: string; reason: string }>
  bansRoom: Array<{ createdAt: number; uid: number; uname: string; text: string; reason: string }>
  alertDanmu: Array<{ ts: number; uid: number; uname: string; text: string; verdict: string; confidence: string; reason: string }>
  config: GuardConfig
  alerts: Array<{ id: number; level: string; code: string; message: string; createdAt: number }>
  removedHighUsers: Array<{ uid: number; removedHigh: number; verdicts: number }>
  ratioUsers: Array<{ uid: number; ratio: number; messages: number; flagged: number }>
  verdicts: Array<{
    id: number
    liveKey: string
    uid: number
    verdict: string
    confidence: string
    category: string
    source: string
    reason: string
    msgIds: string
    createdAt: number
  }>
  pending: { loginUid: number; roomId: number; anchorUid: number } | null
  logs: string[]
  recentDanmu: Array<{ uid: number; uname: string; text: string; ts: number }>
  danmuDropped: number
}

