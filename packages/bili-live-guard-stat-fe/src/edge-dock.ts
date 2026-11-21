export type EdgeSide = 'left' | 'right'

export const EDGE_PEEK_PX = 10
export const EDGE_GAP_PX = 16

export function edgePeekTransform(side: EdgeSide, peek = EDGE_PEEK_PX): string {
  return side === 'left' ? `translateX(calc(-100% + ${peek}px))` : `translateX(calc(100% - ${peek}px))`
}

export function nearerSide(centerX: number, viewportWidth: number): EdgeSide {
  return centerX < viewportWidth / 2 ? 'left' : 'right'
}

export function clampEdgeTop(top: number, buttonHeight: number, viewportHeight: number): number {
  const height = Number.isFinite(buttonHeight) ? Math.max(0, buttonHeight) : 0
  const view = Number.isFinite(viewportHeight) ? Math.max(0, viewportHeight) : 0
  const max = Math.max(0, view - height)
  if (!Number.isFinite(top)) return 0
  return Math.min(max, Math.max(0, top))
}
