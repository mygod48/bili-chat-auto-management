import assert from 'node:assert/strict'
import test from 'node:test'
import { statsHtml } from '../dist/stats-page.js'

test('the stats page is one local document without login material', () => {
  const html = statsHtml()
  assert.match(html, /<!DOCTYPE html>/)
  assert.match(html, /弹幕审核/)
  assert.match(html, /<script type="module">/)
  assert.equal(/SESSDATA|bili_jct/i.test(html), false)
})
