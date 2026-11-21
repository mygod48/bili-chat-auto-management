import { BanPanel } from './BanPanel.tsx'
import { DanmuPanel } from './DanmuPanel.tsx'
import { HandledPanel, OpsPanel } from './OpsPanel.tsx'
import { OverviewPanel } from './OverviewPanel.tsx'
import { CARD_ALERTS, CARD_BANS, CARD_DANMU, CARD_HANDLED, CARD_OVERVIEW } from '../cards.ts'
import type { AlertDanmu, DanmuRow, Overview, SessionBan } from '../types.ts'

export interface CardContext {
  overview?: Overview
  rateText: string
  busy: string
  onAction: (action: string) => Promise<boolean>
  onAlertAct: (
    msgIds: string[],
    op: 'ban' | 'ignore',
    hours: number,
    draft: boolean,
  ) => Promise<{ ok: boolean; draft: string; message: string; appliedIds: string[] }>
  onAlertPolicy: (msgIds: string[], section: 'BANNED' | 'IGNORE', line: string) => Promise<boolean>
  sessionBans: SessionBan[]
  roomBanTick: number
  roomBanComplete: boolean
  recentDanmu: DanmuRow[]
  alerts: AlertDanmu[]
  handled: AlertDanmu[]
  instanceId: string
}

export function CardViewport(props: { componentType: string; ctx: CardContext }) {
  const { componentType, ctx } = props
  if (componentType === CARD_OVERVIEW) {
    return ctx.overview ? (
      <OverviewPanel overview={ctx.overview} rateText={ctx.rateText} busy={ctx.busy} onAction={ctx.onAction} />
    ) : (
      <section className="pane" aria-label="总览" />
    )
  }
  if (componentType === CARD_BANS) {
    return (
      <BanPanel
        sessionBans={ctx.sessionBans}
        roomBanTick={ctx.roomBanTick}
        roomBanComplete={ctx.roomBanComplete}
        instanceId={ctx.instanceId}
      />
    )
  }
  if (componentType === CARD_DANMU) return <DanmuPanel rows={ctx.recentDanmu} instanceId={ctx.instanceId} />
  if (componentType === CARD_ALERTS) {
    return <OpsPanel alerts={ctx.alerts} busy={ctx.busy} onAct={ctx.onAlertAct} onPolicy={ctx.onAlertPolicy} />
  }
  if (componentType === CARD_HANDLED) return <HandledPanel alerts={ctx.handled} />
  return <section className="pane slot-empty">空槽位</section>
}
