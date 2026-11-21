export interface Overview {
  roomId: string
  anchorUid: string
  phase: string
  autoBanEnabled: boolean
  banPermission?: 'unknown' | 'checking' | 'ok' | 'denied'
  collector: string
  collectorLabel: string
  danmuEnabled: boolean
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
  reconnectAt?: number | null
}

export interface DanmuRow {
  uid: string
  uname: string
  text: string
  ts: number
  medalLevel?: number
}

export interface SessionBan {
  createdAt: number
  uid: string
  uname: string
  text: string
  reason: string
  msgId?: string
  prior?: DanmuRow[]
}

export interface AlertDanmu {
  ts: number
  uid: string
  uname: string
  text: string
  verdict: string
  confidence: string
  reason: string
  msgId?: string
  aiOpinion?: string
  prior?: DanmuRow[]
  handlingLabel?: string
  resultLabel?: string
}

export interface RoomTab {
  id: string
  presetName: string
  anchorName: string
  roomId: string
  attentionId: number
}

export interface StatsPayload {
  overview: Overview
  bansSession: SessionBan[]
  alertDanmu: AlertDanmu[]
  handledDanmu: AlertDanmu[]
  logs: string[]
  recentDanmu: DanmuRow[]
  config?: { ban_policy?: string }
}

export interface SpotRow {
  uid: string
  uname: string
  text: string
  verdict: string
  reason: string
}

export interface SpotUsage {
  inputTokens: number
  outputTokens: number
  cacheReadTokens: number
  cacheWriteTokens: number
  totalTokens: number
}

export interface SpotCheckResponse {
  ok: boolean
  message: string
  rows: SpotRow[]
  usage: SpotUsage | null
  costCny: number | null
  peak: boolean
  sampled: number
}

export interface RoomBanRow {
  uid: string
  uname: string
  operatorName?: string
  at?: string
  text?: string
  kind?: 'direct' | 'danmaku'
  role?: string
  recordId?: number
  prior?: DanmuRow[]
}

export interface RoomPage {
  ok: boolean
  message?: string
  rows?: RoomBanRow[]
  totalPage?: number
  page?: number
  hasMore?: boolean
}

export interface ChatTurn {
  id: string
  role: 'user' | 'assistant'
  content: string
}
