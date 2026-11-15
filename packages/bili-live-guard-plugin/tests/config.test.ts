import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { Config, guardFromPlugin } from '../src/dsh/config.ts'

const volatileWrite = Symbol.for('cosmokit.volatile.write')

test('the desktop plugin page gets a client form for the volatile fields', () => {
  const manifest = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
  const client = readFileSync(new URL('../client/client.js', import.meta.url), 'utf8')
  assert.equal(manifest.exports['./client'], './client/client.js')
  assert.equal(manifest.dsh.client.platform, 'web')
  assert.deepEqual(manifest.dsh.client.inject, [
    '@deepseek-ai/dsh-client-ui-settings',
    '@deepseek-ai/dsh-client-ui-plugin-manager',
  ])
  assert.match(client, /plugins\.bundle\.config/)
  assert.match(client, /plugins\.row\.config/)
  assert.match(client, /const ROW_KEY = PACKAGE_NAME \+ '#' \+ ENTRY_ID/)
  assert.match(client, /key: ROW_KEY/)
  assert.match(client, /configForms\.get\(ENTRY_ID\)/)
  for (const field of ['open_stats', 'anchor_uid', 'spam_window_seconds', 'spam_msg_count_threshold', 'ban_policy', 'auto_ban_enabled', 'whitelist_uids', 'temperature']) {
    assert.match(client, new RegExp(field))
  }
  assert.match(client, /弹幕连接情况/)
  assert.match(client, /点击复制/)
  assert.match(client, /默认禁言尺度/)
})

test('the plugin page only receives fields marked volatile', () => {
  assert.equal(Config.dict?.anchor_uid?.meta.volatile, true)
  assert.equal(Config.dict?.spam_window_seconds?.meta.volatile, true)
  assert.equal(Config.dict?.spam_msg_count_threshold?.meta.volatile, true)
  assert.equal(Config.dict?.open_stats?.meta.volatile, true)
  assert.equal(Config.dict?.ban_policy?.meta.volatile, true)
  assert.equal(Config.dict?.advanced?.meta.collapse, true)
  assert.equal(Config.dict?.advanced?.dict?.auto_ban_enabled?.meta.volatile, true)
  assert.equal(Config.dict?.provider?.meta.hidden, true)
  assert.equal(Config.dict?.provider?.meta.volatile, undefined)
})

test('volatile references are read as plain values', () => {
  let anchor = 42
  const config = guardFromPlugin({
    anchor_uid: {
      get: () => anchor,
      [volatileWrite]: () => {},
    },
    advanced: {
      auto_ban_enabled: {
        get: () => false,
        [volatileWrite]: () => {},
      },
    },
  })
  assert.equal(config.anchor_uid, 42)
  assert.equal(config.auto_ban_enabled, false)
  anchor = 7
  assert.equal(guardFromPlugin({
    anchor_uid: { get: () => anchor, [volatileWrite]: () => {} },
  }).anchor_uid, 7)
})
