import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { Config, DEFAULT_FIXED_DANMU, guardFromPlugin } from '../src/dsh/config.ts'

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
  for (const field of ['open_stats', 'anchor_uid', 'spam_window_seconds', 'spam_msg_count_threshold', 'spam_only_when_live', 'anchor_profile', 'ban_policy', 'fixed_danmu', 'auto_ban_enabled', 'whitelist_uids', 'temperature']) {
    assert.match(client, new RegExp(field))
  }
  assert.equal(client.includes('弹幕连接情况'), false)
  assert.equal(client.includes('连接直播间弹幕'), false)
  assert.equal(client.includes('断开直播间弹幕'), false)
  assert.match(client, /--guard-text/)
  assert.match(client, /预设列表/)
  assert.match(client, /实例列表/)
  assert.match(client, /实例uuid/)
  assert.match(client, /data-guard-dialog/)
  assert.match(client, /点击复制/)
  assert.match(client, /默认禁言尺度/)
  assert.match(client, /主播基本信息/)
  assert.match(client, /修改禁言预设/)
  assert.match(client, /当前尺度/)
  assert.match(client, /新禁言尺度/)
  assert.match(client, /要如何修改？/)
  assert.match(client, /执行AI修改/)
  assert.match(client, /根据主播基本信息修改禁言尺度/)
  assert.match(client, /pending === 'profile' \? '生成中…' : '根据主播基本信息修改禁言尺度'/)
  assert.match(client, /pending === 'instruction' \? '生成中…' : '执行AI修改'/)
  assert.match(client, /aria-busy/)
})

test('the plugin page only receives fields marked volatile', () => {
  assert.equal(Config.dict?.anchor_uid?.meta.volatile, true)
  assert.equal(Config.dict?.spam_window_seconds?.meta.volatile, true)
  assert.equal(Config.dict?.spam_msg_count_threshold?.meta.volatile, true)
  assert.equal(Config.dict?.spam_only_when_live?.meta.volatile, true)
  assert.equal(guardFromPlugin({}).spam_only_when_live, false)
  assert.match(guardFromPlugin({}).fixed_danmu, /老板大气！点点红包抽礼物！/)
  assert.match(DEFAULT_FIXED_DANMU, /老板大气，抽到红包就上舰！/)
  assert.equal(Config.dict?.fixed_danmu?.meta.volatile, true)
  assert.equal(guardFromPlugin({ spam_only_when_live: true }).spam_only_when_live, true)
  assert.equal(Config.dict?.open_stats?.meta.volatile, true)
  assert.equal(Config.dict?.anchor_profile?.meta.volatile, true)
  assert.equal(guardFromPlugin({ anchor_profile: '健身主播' }).anchor_profile, '健身主播')
  assert.equal(Config.dict?.ban_policy?.meta.volatile, true)
  assert.equal(Config.dict?.advanced?.meta.collapse, true)
  assert.equal(Config.dict?.advanced?.dict?.auto_ban_enabled?.meta.volatile, true)
  assert.equal(Config.dict?.provider?.meta.hidden, true)
  assert.equal(Config.dict?.provider?.meta.volatile, undefined)
})

test('a previously stored numeric uid is kept as a digit string', () => {
  const config = Config({
    anchor_uid: 3546568030423351,
    advanced: { whitelist_uids: [7, '3546568030423351'] },
  })
  assert.equal(config.anchor_uid.get(), '3546568030423351')
  assert.deepEqual(guardFromPlugin(config).whitelist_uids, ['7', '3546568030423351'])
  assert.equal(guardFromPlugin(config).anchor_uid, '3546568030423351')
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
  assert.equal(config.anchor_uid, '42')
  assert.equal(config.auto_ban_enabled, false)
  anchor = 7
  assert.equal(guardFromPlugin({
    anchor_uid: { get: () => anchor, [volatileWrite]: () => {} },
  }).anchor_uid, '7')
})
