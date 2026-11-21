import { CARD_ALERTS, CARD_BANS, CARD_DANMU, CARD_OVERVIEW, CARD_TYPES, COLUMN_LIVE, COLUMN_STATUS } from '../cards.ts'

export const LAYOUT_STORAGE_KEY = 'bili-live-guard-stat-fe.layout'
export const MAX_SLOT_DEPTH = 3

export interface CardSlot {
  id: string
  componentType: string
  size?: string
  split?: 'vertical'
  children?: CardSlot[]
}

export interface LayoutColumn {
  id: string
  size?: string
  cards: CardSlot[]
}

export interface LayoutState {
  columns: LayoutColumn[]
}

export type LayoutIdFactory = () => string

interface SlotLocation {
  slot: CardSlot
  depth: number
  parent: CardSlot | null
}

export function createLayoutId(): string {
  return crypto.randomUUID()
}

export function defaultLayout(): LayoutState {
  return {
    columns: [
      {
        id: COLUMN_STATUS,
        size: '50%',
        cards: [
          { id: 'slot-overview', componentType: CARD_OVERVIEW, size: '50%' },
          { id: 'slot-bans', componentType: CARD_BANS, size: '50%' },
        ],
      },
      {
        id: COLUMN_LIVE,
        size: '50%',
        cards: [
          { id: 'slot-danmu', componentType: CARD_DANMU, size: '50%' },
          { id: 'slot-alerts', componentType: CARD_ALERTS, size: '50%' },
        ],
      },
    ],
  }
}

export function isLeaf(slot: CardSlot): boolean {
  return slot.split !== 'vertical' || !slot.children || slot.children.length < 2
}

export function parseLayout(raw: string): LayoutState | null {
  try {
    return parseState(JSON.parse(raw) as unknown)
  } catch {
    return null
  }
}

export function placeCard(state: LayoutState, slotId: string, componentType: string): LayoutState {
  const target = findSlot(state, slotId)
  if (!target || !isLeaf(target) || !CARD_TYPES.has(componentType)) return state
  return updateSlot(stripType(state, componentType), slotId, (slot) => ({ ...slot, componentType }))
}

export function placeCardOnColumn(
  state: LayoutState,
  columnId: string,
  componentType: string,
  createId: LayoutIdFactory,
): LayoutState {
  if (!state.columns.some((column) => column.id === columnId) || !CARD_TYPES.has(componentType)) return state
  const cleared = stripType(state, componentType)
  return {
    columns: cleared.columns.map((column) =>
      column.id === columnId
        ? { ...column, cards: appendSized(column.cards, { id: createId(), componentType }) }
        : column,
    ),
  }
}

export function clearSlot(state: LayoutState, id: string): LayoutState {
  return updateSlot(state, id, (slot) => (isLeaf(slot) ? { ...slot, componentType: '' } : slot))
}

export function deleteSlot(state: LayoutState, id: string): LayoutState {
  return {
    columns: state.columns.map((column) => ({ ...column, cards: removeFromSlots(column.cards, id).slots })),
  }
}

export function splitLeaf(state: LayoutState, id: string, createId: LayoutIdFactory): LayoutState {
  const found = findInColumns(state, id)
  if (!found || !isLeaf(found.slot)) return state
  if (found.parent?.split === 'vertical') {
    return updateSlot(state, found.parent.id, (parent) => ({
      ...parent,
      children: appendSized(parent.children ?? [], { id: createId(), componentType: '' }),
    }))
  }
  if (found.depth >= MAX_SLOT_DEPTH) return state
  return updateSlot(state, id, (slot) => ({
    id: slot.id,
    size: slot.size,
    componentType: '',
    split: 'vertical',
    children: [
      { id: createId(), componentType: slot.componentType, size: '50%' },
      { id: createId(), componentType: '', size: '50%' },
    ],
  }))
}

export function addCardSlot(state: LayoutState, columnId: string, createId: LayoutIdFactory): LayoutState {
  return {
    columns: state.columns.map((column) =>
      column.id === columnId ? { ...column, cards: appendSized(column.cards, { id: createId(), componentType: '' }) } : column,
    ),
  }
}

export function addColumn(state: LayoutState, createId: LayoutIdFactory): LayoutState {
  return { columns: appendSized(state.columns, { id: createId(), cards: [] }) }
}

export function deleteColumn(state: LayoutState, columnId: string): LayoutState {
  if (state.columns.length < 2) return state
  const columns = renormalize(state.columns.filter((column) => column.id !== columnId))
  if (columns.length === 0) return state
  return { columns }
}

export function splitterDrag(
  sizes: number[],
  phase: 'move' | 'end',
  editing: boolean,
): { sizes: number[]; persist: boolean } {
  return { sizes, persist: phase === 'end' && !editing }
}

export function resizeColumns(state: LayoutState, sizes: number[]): LayoutState {
  if (sizes.length !== state.columns.length) return state
  return { columns: applyPixelSizes(state.columns, sizes) }
}

export function resizeColumnCards(state: LayoutState, columnId: string, sizes: number[]): LayoutState {
  return {
    columns: state.columns.map((column) => {
      if (column.id !== columnId || sizes.length !== column.cards.length) return column
      return { ...column, cards: applyPixelSizes(column.cards, sizes) }
    }),
  }
}

export function resizeSlotChildren(state: LayoutState, slotId: string, sizes: number[]): LayoutState {
  return updateSlot(state, slotId, (slot) => {
    if (!slot.children || sizes.length !== slot.children.length) return slot
    return { ...slot, children: applyPixelSizes(slot.children, sizes) }
  })
}

function parseState(value: unknown): LayoutState | null {
  if (!value || typeof value !== 'object') return null
  const record = value as { columns?: unknown }
  if (!Array.isArray(record.columns) || record.columns.length === 0) return null
  const seen = new Set<string>()
  const columns: LayoutColumn[] = []
  for (const item of record.columns) {
    const column = parseColumn(item, seen)
    if (!column) return null
    columns.push(column)
  }
  return { columns }
}

function parseColumn(value: unknown, seen: Set<string>): LayoutColumn | null {
  if (!value || typeof value !== 'object') return null
  const column = value as { id?: unknown; size?: unknown; cards?: unknown }
  if (typeof column.id !== 'string' || column.id === '' || seen.has(column.id)) return null
  if (!Array.isArray(column.cards)) return null
  seen.add(column.id)
  const cards: CardSlot[] = []
  for (const item of column.cards) {
    const slot = parseSlot(item, 1, seen)
    if (!slot) return null
    cards.push(slot)
  }
  return { id: column.id, size: parseSize(column.size), cards }
}

function parseSlot(value: unknown, depth: number, seen: Set<string>): CardSlot | null {
  if (depth > MAX_SLOT_DEPTH || !value || typeof value !== 'object') return null
  const slot = value as { id?: unknown; componentType?: unknown; size?: unknown; split?: unknown; children?: unknown }
  if (typeof slot.id !== 'string' || slot.id === '' || seen.has(slot.id)) return null
  if (typeof slot.componentType !== 'string') return null
  seen.add(slot.id)
  const size = parseSize(slot.size)
  if (slot.split === 'vertical' && Array.isArray(slot.children)) {
    const children: CardSlot[] = []
    for (const child of slot.children) {
      const parsed = parseSlot(child, depth + 1, seen)
      if (!parsed) return null
      children.push(parsed)
    }
    if (children.length >= 2) return { id: slot.id, componentType: '', size, split: 'vertical', children }
    if (children.length === 1) return { ...children[0], id: slot.id, size: size ?? children[0].size }
  }
  return { id: slot.id, componentType: CARD_TYPES.has(slot.componentType) ? slot.componentType : '', size }
}

function parseSize(value: unknown): string | undefined {
  if (typeof value !== 'string' || !value.endsWith('%')) return undefined
  const size = Number(value.slice(0, -1))
  if (!Number.isFinite(size) || size <= 0) return undefined
  return value
}

function findSlot(state: LayoutState, id: string): CardSlot | null {
  for (const column of state.columns) {
    const found = walkSlots(column.cards, id)
    if (found) return found
  }
  return null
}

function walkSlots(slots: CardSlot[], id: string): CardSlot | null {
  for (const slot of slots) {
    if (slot.id === id) return slot
    if (slot.children) {
      const found = walkSlots(slot.children, id)
      if (found) return found
    }
  }
  return null
}

function findInColumns(state: LayoutState, id: string): SlotLocation | null {
  for (const column of state.columns) {
    const found = findLocation(column.cards, id, 1, null)
    if (found) return found
  }
  return null
}

function findLocation(slots: CardSlot[], id: string, depth: number, parent: CardSlot | null): SlotLocation | null {
  for (const slot of slots) {
    if (slot.id === id) return { slot, depth, parent }
    if (slot.children) {
      const found = findLocation(slot.children, id, depth + 1, slot)
      if (found) return found
    }
  }
  return null
}

function stripType(state: LayoutState, componentType: string): LayoutState {
  return {
    columns: state.columns.map((column) => ({
      ...column,
      cards: mapSlots(column.cards, (slot) => (slot.componentType === componentType ? { ...slot, componentType: '' } : slot)),
    })),
  }
}

function updateSlot(state: LayoutState, id: string, visit: (slot: CardSlot) => CardSlot): LayoutState {
  return {
    columns: state.columns.map((column) => ({
      ...column,
      cards: mapSlots(column.cards, (slot) => (slot.id === id ? visit(slot) : slot)),
    })),
  }
}

function mapSlots(slots: CardSlot[], visit: (slot: CardSlot) => CardSlot): CardSlot[] {
  return slots.map((slot) => {
    const next = visit(slot)
    if (!next.children) return next
    return { ...next, children: mapSlots(next.children, visit) }
  })
}

function removeFromSlots(slots: CardSlot[], id: string): { slots: CardSlot[]; changed: boolean } {
  if (slots.some((slot) => slot.id === id)) {
    return { slots: renormalize(slots.filter((slot) => slot.id !== id)), changed: true }
  }
  let changed = false
  const next = slots.map((slot) => {
    if (!slot.children) return slot
    if (slot.children.some((child) => child.id === id)) {
      changed = true
      const kept = renormalize(slot.children.filter((child) => child.id !== id))
      if (kept.length <= 1) return promote(slot, kept[0])
      return { ...slot, children: kept }
    }
    const nested = removeFromSlots(slot.children, id)
    if (!nested.changed) return slot
    changed = true
    return { ...slot, children: nested.slots }
  })
  return { slots: changed ? next : slots, changed }
}

function promote(parent: CardSlot, child: CardSlot | undefined): CardSlot {
  if (!child) return { id: parent.id, componentType: '', size: parent.size }
  return { ...child, id: parent.id, size: parent.size }
}

function appendSized<T extends { size?: string }>(items: T[], item: T): T[] {
  if (items.length === 0) return [{ ...item, size: '100%' }]
  const weights = renormalize(items)
  const scale = items.length / (items.length + 1)
  let used = 0
  const shrunk = weights.map((current) => {
    const size = trimPercent(parsePercent(current.size) * scale)
    used += Number(size.slice(0, -1))
    return { ...current, size }
  })
  return [...shrunk, { ...item, size: trimPercent(100 - used) }]
}

function renormalize<T extends { size?: string }>(items: T[]): T[] {
  if (items.length === 0) return []
  const weights = items.map((item) => parsePercent(item.size))
  const base = weights.every((weight) => weight > 0) ? weights : items.map(() => 1)
  const sum = base.reduce((total, weight) => total + weight, 0)
  return items.map((item, index) => ({ ...item, size: trimPercent((base[index] / sum) * 100) }))
}

function applyPixelSizes<T extends { size?: string }>(items: T[], sizes: number[]): T[] {
  const total = sizes.reduce((sum, size) => sum + size, 0)
  if (total <= 0) return items
  return items.map((item, index) => ({ ...item, size: trimPercent((sizes[index] / total) * 100) }))
}

function parsePercent(size: string | undefined): number {
  if (!size?.endsWith('%')) return 0
  const value = Number(size.slice(0, -1))
  return Number.isFinite(value) && value > 0 ? value : 0
}

function trimPercent(value: number): string {
  return `${value.toFixed(2)}%`
}
