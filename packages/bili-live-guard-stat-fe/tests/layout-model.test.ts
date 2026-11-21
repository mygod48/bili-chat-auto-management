import assert from 'node:assert/strict'
import test from 'node:test'
import { preferSlotCollisions } from '../src/layout/collision.ts'
import {
  addCardSlot,
  clearSlot,
  defaultLayout,
  deleteColumn,
  deleteSlot,
  parseLayout,
  placeCard,
  resizeColumnCards,
  splitLeaf,
  splitterDrag,
} from '../src/layout/model.ts'

function ids() {
  let n = 0
  return () => {
    n += 1
    return `id-${n}`
  }
}

function hit(type: string) {
  return { data: { droppableContainer: { data: { current: { type } } } } }
}

test('default layout round-trips and keeps the four cards', () => {
  const layout = defaultLayout()
  assert.deepEqual(parseLayout(JSON.stringify(layout)), layout)
  const types = layout.columns.flatMap((column) => column.cards.map((card) => card.componentType))
  assert.deepEqual(types, ['overview', 'bans', 'danmu', 'alerts'])
})

test('placing a card clears it from the previous slot', () => {
  const next = placeCard(defaultLayout(), 'slot-alerts', 'overview')
  const cards = next.columns.flatMap((column) => column.cards)
  assert.equal(cards.find((card) => card.id === 'slot-overview')?.componentType, '')
  assert.equal(cards.find((card) => card.id === 'slot-alerts')?.componentType, 'overview')
})

test('clear and delete let the remaining column slot fill the column', () => {
  const cleared = clearSlot(defaultLayout(), 'slot-overview')
  assert.equal(cleared.columns[0]?.cards[0]?.componentType, '')
  const deleted = deleteSlot(defaultLayout(), 'slot-bans')
  assert.deepEqual(
    deleted.columns[0]?.cards.map((card) => [card.componentType, card.size]),
    [['overview', '100.00%']],
  )
})

test('splitting a column slot then a child grows one horizontal row', () => {
  const createId = ids()
  const split = splitLeaf(defaultLayout(), 'slot-overview', createId)
  const row = split.columns[0]?.cards[0]
  assert.equal(row?.split, 'vertical')
  assert.equal(row?.children?.[0]?.componentType, 'overview')
  assert.equal(row?.children?.[1]?.componentType, '')
  const wider = splitLeaf(split, row?.children?.[0]?.id ?? '', createId)
  assert.equal(wider.columns[0]?.cards[0]?.children?.length, 3)
})

test('deleting one side of a split promotes the remaining card', () => {
  const split = splitLeaf(defaultLayout(), 'slot-overview', ids())
  const rightId = split.columns[0]?.cards[0]?.children?.[1]?.id ?? ''
  const slot = deleteSlot(split, rightId).columns[0]?.cards[0]
  assert.equal(slot?.id, 'slot-overview')
  assert.equal(slot?.componentType, 'overview')
  assert.equal(slot?.split, undefined)
})

test('a leaf nested to the depth limit cannot split again when it is not already in a row', () => {
  const deep = {
    columns: [
      {
        id: 'only',
        cards: [
          {
            id: 'top',
            componentType: '',
            children: [
              {
                id: 'mid',
                componentType: '',
                children: [{ id: 'leaf', componentType: 'danmu' }],
              },
            ],
          },
        ],
      },
    ],
  }
  assert.equal(splitLeaf(deep, 'leaf', ids()), deep)
})

test('new slots and deleted columns renormalize their sizes', () => {
  const added = addCardSlot(defaultLayout(), 'status', ids())
  assert.equal(added.columns[0]?.cards.length, 3)
  assert.equal(added.columns[0]?.cards[2]?.componentType, '')
  const removed = deleteColumn(defaultLayout(), 'live')
  assert.deepEqual(
    removed.columns.map((column) => [column.id, column.size]),
    [['status', '100.00%']],
  )
  assert.equal(deleteColumn(removed, 'status'), removed)
})

test('invalid layout json is rejected and unknown cards become empty', () => {
  assert.equal(parseLayout('{'), null)
  assert.equal(
    parseLayout(
      JSON.stringify({
        columns: [
          {
            id: 'status',
            cards: [
              { id: 'a', componentType: 'overview' },
              { id: 'a', componentType: 'bans' },
            ],
          },
        ],
      }),
    ),
    null,
  )
  const parsed = parseLayout(JSON.stringify({ columns: [{ id: 'status', cards: [{ id: 'a', componentType: 'nope' }] }] }))
  assert.equal(parsed?.columns[0]?.cards[0]?.componentType, '')
})

test('a drag keeps the pointer ratio and only stores it when the drag ends outside editing', () => {
  const next = resizeColumnCards(defaultLayout(), 'status', [100, 300])
  assert.deepEqual(
    next.columns[0]?.cards.map((card) => card.size),
    ['25.00%', '75.00%'],
  )
  assert.deepEqual(splitterDrag([100, 300], 'move', false), { sizes: [100, 300], persist: false })
  assert.deepEqual(splitterDrag([100, 300], 'end', false), { sizes: [100, 300], persist: true })
  assert.equal(splitterDrag([100, 300], 'end', true).persist, false)
})

test('slot drops win over the column under the pointer', () => {
  const slot = hit('slot')
  const column = hit('column')
  assert.deepEqual(preferSlotCollisions([column, slot], []), [slot])
  assert.deepEqual(preferSlotCollisions([], [column, slot]), [slot])
  assert.deepEqual(preferSlotCollisions([], [column]), [column])
})
