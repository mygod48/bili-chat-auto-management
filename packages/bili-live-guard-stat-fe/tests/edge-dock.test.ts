import assert from 'node:assert/strict'
import test from 'node:test'
import { clampEdgeTop, EDGE_GAP_PX, EDGE_PEEK_PX, edgePeekTransform, nearerSide } from '../src/edge-dock.ts'

test('a dock snaps to the nearer side and stays inside the viewport', () => {
  assert.equal(nearerSide(100, 800), 'left')
  assert.equal(nearerSide(500, 800), 'right')
  assert.equal(clampEdgeTop(900, 40, 800), 760)
  assert.equal(clampEdgeTop(-20, 40, 800), 0)
  assert.equal(EDGE_PEEK_PX, 10)
  assert.equal(EDGE_GAP_PX, 16)
  assert.equal(edgePeekTransform('right'), 'translateX(calc(100% - 10px))')
  assert.equal(edgePeekTransform('left'), 'translateX(calc(-100% + 10px))')
})
