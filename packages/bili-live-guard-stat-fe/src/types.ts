export interface Overview {
  roomId: number
  anchorUid: number
  phase: string
  autoBanEnabled: boolean
  collector: string
  collectorLabel: string
  danmuEnabled: boolean
  liveState: 'unknown' | 'on' | 'off'
  apiConnected: boolean
  danmuPerMin: number
  sessionBanCount: number
  roomBanTick: number
  roomBanComplete: boolean
}

export interface DanmuRow {
  uid: number
  uname: string
  text: string
  ts: number
}

export interface SessionBan {
  createdAt: number
  uid: number
  uname: string
  text: string
  reason: string
}

export interface AlertDanmu {
  ts: number
  uid: number
  uname: string
  text: string
  verdict: string
  confidence: string
  reason: string
}

export interface StatsPayload {
  overview: Overview
  bansSession: SessionBan[]
  alertDanmu: AlertDanmu[]
  logs: string[]
  recentDanmu: DanmuRow[]
}

export interface RoomBanRow {
  uid: number
  uname: string
  operatorName?: string
  at?: string
  text?: string
  kind?: 'direct' | 'danmaku'
  role?: string
  recordId?: number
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
  id: number
  role: 'user' | 'assistant'
  content: string
}
