import { pointerWithin, rectIntersection, type CollisionDetection } from '@dnd-kit/core'

interface CollisionLike {
  data?: {
    droppableContainer?: {
      data?: { current?: { type?: string } }
    }
  }
}

export function preferSlotCollisions<T extends CollisionLike>(pointerHits: T[], rectHits: T[]): T[] {
  const slots = pointerHits.filter((hit) => hitType(hit) === 'slot')
  if (slots.length > 0) return slots
  const columns = pointerHits.filter((hit) => hitType(hit) === 'column')
  if (columns.length > 0) return columns
  const rectSlots = rectHits.filter((hit) => hitType(hit) === 'slot')
  if (rectSlots.length > 0) return rectSlots
  const rectColumns = rectHits.filter((hit) => hitType(hit) === 'column')
  if (rectColumns.length > 0) return rectColumns
  return rectHits
}

export const slotFirstCollision: CollisionDetection = (args) => preferSlotCollisions(pointerWithin(args), rectIntersection(args))

function hitType(hit: CollisionLike): string | undefined {
  return hit.data?.droppableContainer?.data?.current?.type
}
