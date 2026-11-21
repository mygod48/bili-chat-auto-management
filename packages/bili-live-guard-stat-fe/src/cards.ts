export const CARD_OVERVIEW = 'overview'
export const CARD_BANS = 'bans'
export const CARD_DANMU = 'danmu'
export const CARD_ALERTS = 'alerts'
export const CARD_HANDLED = 'handled'

export const COLUMN_STATUS = 'status'
export const COLUMN_LIVE = 'live'

export const CARD_CATALOG = [
  { type: CARD_OVERVIEW, title: '总览' },
  { type: CARD_BANS, title: '禁言用户' },
  { type: CARD_DANMU, title: '实时弹幕' },
  { type: CARD_ALERTS, title: '待处理告警弹幕' },
  { type: CARD_HANDLED, title: '已处理告警弹幕' },
] as const

export const CARD_TYPES: ReadonlySet<string> = new Set(CARD_CATALOG.map((card) => card.type))
