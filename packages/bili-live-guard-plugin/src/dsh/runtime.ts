import { randomUUID } from 'node:crypto'
import { createServer, type Server } from 'node:http'
import { adminMessages, adminSystem, parseAdminReply, type AdminTurn } from '../analysis/admin.ts'
import { durationLabel, describeModeration, sendBan, sendUnban, type BanDuration } from '../analysis/ban.ts'
import { acceptMerged, acceptPolicy, ADAPT_SYSTEM, ADDRESS_NOTE, adaptPrompt, clipDraft, DRAFT_SYSTEM, draftPrompt, effectivePolicy, insertPolicyLine, keepsSectionText, MERGE_SYSTEM, mergePrompt, OPERATE_SYSTEM, operatePrompt, TIDY_SYSTEM, tidyPrompt, type PolicySection } from '../analysis/policy-text.ts'
import { renamePolicyLevels, reviewPrompt, userPrompt } from '../analysis/prompt.ts'
import { handlingModeLabel, handlingResultLabel, handlingResultOf } from '../analysis/handling.ts'
import { setLogSink } from './redact.ts'
import { sanitizeConfig, type GuardConfig } from './config.ts'
import { BarrageDb, type PriorDanmu } from '../analysis/db.ts'

export interface AlertActResult {
  ok: boolean
  message: string
  draft: string
  appliedIds: string[]
}
import { freshFilter, handleBatch } from '../analysis/pipeline.ts'
import { appendCapped, collectorLabel, runCollector, type LiveTarget } from '../collector/collector.ts'
import { emptyGov, effectiveBanEnabled, minuteOf, quotaRemaining, arm, disarm, resetCircuit, type GovSnapshot } from '../analysis/governance.ts'
import Big from 'big.js'
import { flashCny, flashCost, usageDetail, type TokenUsage } from '../analysis/cost.ts'
import { completeWithLlm, resolveLlmRoute, type LlmReport } from '../analysis/llm.ts'
import { latestDanmu, spotRows, type SpotRow } from '../analysis/spot-check.ts'
import { defaultDataDir, sessionPath, sqlitePath } from '../analysis/paths.ts'
import { anchorNameByUid, fetchLiveKey, roomIdByUid } from '../analysis/room-resolve.ts'
import {
  instanceSqlitePath,
  readRegistry,
  registryPath,
  removeInstanceDb,
  writeRegistry,
  type InstanceRecord,
  type InstanceView,
  type PresetRecord,
} from '../analysis/registry.ts'
import { attachHint } from '../analysis/error-hint.ts'
import { logInfo } from './redact.ts'
import { cookieHeader, SessionStore } from '../analysis/session-store.ts'
import { runSelfCheck } from '../analysis/self-check.ts'
import { fetchSilentPage, matchesBan, parseRoomBlock, ROOM_PAGE_SIZE, SCAN_PAGE_SIZE, type RoomBan, type SilentPage } from '../analysis/silent-list.ts'
import type { SyncPayload } from '../analysis/sync-handler.ts'
import type { IncomingDanmu } from '../collector/filter.ts'
import type { FilterState } from '../collector/filter.ts'
import { SerialGate } from '../analysis/queue.ts'
import { handleRequest } from '../analysis/http.ts'
import type { StatsPayload } from '../analysis/stats-payload.ts'
import { isPositiveId, SYNC_PORTS, type BiliId } from 'bili-live-guard-typings'

const host = '127.0.0.1'

interface PolicyWrite {
  ok: boolean
  message: string
  policy: string
}

interface MonitorOwner {
  port: number | null
  onWorkerConfig(presetId: string, config: GuardConfig, source: Runtime): void
  getBanPolicy(anchorUid: BiliId): { ok: boolean; message: string; policy: string; usingDefault: boolean }
  getCurrentBanPolicy(): { ok: boolean; message: string; policy: string; usingDefault: boolean }
  setBanPolicy(anchorUid: BiliId, policy: string): { ok: boolean; message: string }
  saveBanPolicy(anchorUid: BiliId, policy: string): Promise<PolicyWrite>
  operateBanPolicy(anchorUid: BiliId, instruction: string): Promise<PolicyWrite>
  previewBanPolicy(policy: string, instruction: string, profile: string, mode?: 'instruction' | 'profile'): Promise<PolicyWrite>
  tidyBanPolicy(anchorUid: BiliId | null): Promise<PolicyWrite>
}

export interface RuntimeOptions {
  dataDir?: string
  sqliteFile?: string
  config?: Partial<GuardConfig>
  lockConfig?: boolean
  sessions?: SessionStore
  roomId?: BiliId
  anchorName?: string
  presetId?: string
  owner?: MonitorOwner
  fetchImpl?: typeof fetch
  completer?: (system: string, user: string, temperature: number) => Promise<string>
  now?: () => number
  llm?: () => unknown
}

export class Runtime {
  readonly db: BarrageDb
  readonly sessions: SessionStore
  readonly filter: FilterState
  readonly queue = new SerialGate()
  readonly fetchImpl: typeof fetch
  readonly now: () => number
  config: GuardConfig
  gov: GovSnapshot
  port: number | null = null
  collectorStatus = 'idle'
  danmuEnabled = false
  reconnectAt: number | null = null
  private reconnectNonce = 0
  logs: string[] = []
  recentDanmu: Array<{ uid: BiliId; uname: string; text: string; ts: number; medalLevel?: number }> = []
  danmuDropped = 0
  liveState: 'unknown' | 'on' | 'off' = 'unknown'
  apiConnected = false
  private activeModel = ''
  danmuPerMin = 0
  private meterTimer: ReturnType<typeof setInterval> | null = null
  conflict: { extensionRoom: BiliId; lookedUp: BiliId } | null = null
  lookedRoom = ''
  fixedRoomId = ''
  anchorName = ''
  presetId = ''
  readonly presets: PresetRecord[] = []
  readonly instances: InstanceRecord[] = []
  private readonly workers = new Map<string, Runtime>()
  private readonly dataDir: string
  private readonly registryFile: string
  private readonly owner: MonitorOwner | null
  private collectorsAttached = false
  private parseStreak = 0
  private liveKeyCache = { key: '', at: 0, roomId: '' }
  private server: Server | null = null
  private collectorStop: (() => void) | null = null
  private stopped = false
  private roomBanTick = 0
  private roomBanComplete = false
  private banPermission: 'unknown' | 'checking' | 'ok' | 'denied' = 'unknown'
  private permissionGen = 0
  private permissionQueued = false
  private readonly nameCache = new Map<BiliId, { name: string; at: number }>()
  private readonly llm?: () => unknown
  private readonly completer?: RuntimeOptions['completer']
  private runActiveMs = 0
  private runMeterAt = 0
  private runTokens = new Big(0)
  private runCostCny = new Big(0)
  private runCacheHitTokens = new Big(0)
  private runPromptTokens = new Big(0)
  private runCalls = 0

  constructor(options: RuntimeOptions = {}) {
    const dir = options.dataDir ?? defaultDataDir()
    this.dataDir = dir
    this.registryFile = registryPath(dir)
    this.owner = options.owner ?? null
    this.presetId = options.presetId ?? ''
    this.fixedRoomId = options.roomId ?? ''
    this.anchorName = options.anchorName ?? ''
    this.db = new BarrageDb(options.sqliteFile ?? sqlitePath(dir))
    this.sessions = options.sessions ?? new SessionStore(sessionPath(dir))
    this.filter = freshFilter()
    this.fetchImpl = options.fetchImpl ?? fetch
    this.now = options.now ?? Date.now
    this.llm = options.llm
    this.completer = options.completer
    const seeded = sanitizeConfig(options.config ?? {})
    if (options.lockConfig) {
      this.config = seeded
      this.db.saveConfig(this.config)
    } else {
      this.config = this.db.loadConfig() ? sanitizeConfig(this.db.loadConfig(), seeded) : seeded
    }
    this.gov = this.db.loadGov() ?? emptyGov(this.now())
    const streak = this.db.getState('parse_streak')
    this.parseStreak = streak ? Number(streak) || 0 : 0
    this.db.purgeRaw(this.now())
    if (!this.owner) {
      this.loadRegistry()
      this.migratePolicies()
      setLogSink((line) => this.pushLog(line))
    }
    const renamedPolicy = renamePolicyLevels(this.config.ban_policy)
    if (renamedPolicy !== this.config.ban_policy) {
      this.config = { ...this.config, ban_policy: renamedPolicy }
      this.db.saveConfig(this.config)
    }
  }

  executionCsrf(): string {
    return this.sessions.load().execution?.cookies.bili_jct ?? ''
  }

  anchorUid(): BiliId {
    if (this.owner) return this.config.anchor_uid
    return this.sessions.load().execution?.anchorUid || this.config.anchor_uid
  }

  roomId(): BiliId {
    if (this.owner) return this.fixedRoomId
    return this.sessions.load().execution?.roomId || this.lookedRoom
  }

  acceptSync(session: SyncPayload): void {
    const result = this.sessions.applySync(session)
    if (result.pendingSwitch) this.db.addAlert('warn', 'account_switch', '登录 UID 与当前执行账号不同，需要在统计页确认', this.now())
    this.invalidateBanPermission()
    if (!this.owner) {
      for (const worker of this.workers.values()) worker.invalidateBanPermission()
    }
    void this.checkRoom().catch(() => {})
  }

  invalidateBanPermission(): void {
    this.permissionGen += 1
    this.permissionQueued = false
    if (this.banPermission !== 'denied') this.banPermission = 'unknown'
  }

  private ensureBanPermissionCheck(): void {
    if (!this.config.auto_ban_enabled || this.permissionQueued) return
    this.permissionQueued = true
    this.startBanPermissionCheck()
  }

  private startBanPermissionCheck(): void {
    const gen = ++this.permissionGen
    if (this.banPermission !== 'denied') this.banPermission = 'checking'
    void this.finishBanPermission(gen)
  }

  private async finishBanPermission(gen: number): Promise<void> {
    const session = this.sessions.load().execution
    const roomId = this.roomId()
    let ok = false
    if (session && isPositiveId(roomId) && isPositiveId(session.loginUid)) {
      ok = await runSelfCheck({
        fetchImpl: this.fetchImpl,
        cookieHeader: cookieHeader(session),
        loginUid: session.loginUid,
        anchorUid: this.anchorUid(),
        roomId,
      })
    }
    if (gen !== this.permissionGen || !this.config.auto_ban_enabled) return
    this.banPermission = ok ? 'ok' : 'denied'
    this.gov = { ...this.gov, selfCheckAt: this.now(), selfCheckOk: ok }
    this.db.saveGov(this.gov)
  }

  async checkRoom(): Promise<void> {
    if (this.owner) return
    const execution = this.sessions.load().execution
    const extensionRoom = execution?.roomId ?? ''
    const anchor = execution?.anchorUid || this.config.anchor_uid
    const looked = await roomIdByUid(anchor, this.fetchImpl)
    if (!looked) return
    if (!extensionRoom) this.lookedRoom = looked
    if (extensionRoom && looked !== extensionRoom) {
      if (this.conflict?.extensionRoom !== extensionRoom || this.conflict.lookedUp !== looked) {
        this.conflict = { extensionRoom, lookedUp: looked }
        this.db.addAlert('warn', 'room_conflict', `扩展房间 ${extensionRoom} 与主播 UID 查询到的 ${looked} 不一致，采集使用扩展房间`, this.now())
      }
    }
  }

  async liveKey(): Promise<string> {
    const roomId = this.roomId()
    if (!isPositiveId(roomId)) return 'room:0:unknown'
    if (this.liveKeyCache.roomId === roomId && this.now() - this.liveKeyCache.at < 60_000 && this.liveKeyCache.key) {
      return this.liveKeyCache.key
    }
    const key = await fetchLiveKey(roomId, this.fetchImpl).catch(() => `room:${roomId}:unknown`)
    this.liveKeyCache = { key, at: this.now(), roomId }
    return key
  }

  async handleBatch(messages: IncomingDanmu[]): Promise<{ status: number; body: { ok: boolean; message: string } }> {
    return handleBatch(
      {
        config: () => this.config,
        db: this.db,
        sessions: this.sessions,
        filter: this.filter,
        gov: () => this.gov,
        setGov: (snapshot) => {
          this.gov = snapshot
          this.db.saveGov(snapshot)
        },
        queue: this.queue,
        now: this.now,
        fetchImpl: this.fetchImpl,
        complete: (system, user, temperature) => this.complete(system, user, temperature),
        parseStreak: () => this.parseStreak,
        setParseStreak: (streak) => {
          this.parseStreak = streak
          this.db.setState('parse_streak', String(streak))
        },
        liveKey: () => this.liveKey(),
        roomId: () => this.roomId(),
        anchorUid: () => this.anchorUid(),
        liveState: () => this.liveState,
        alert: (level, code, message) => this.db.addAlert(level, code, message, this.now()),
      },
      messages,
    )
  }

  private async complete(system: string, user: string, temperature: number): Promise<string> {
    return (await this.completeReport(system, user, temperature)).text
  }

  private async completeReport(system: string, user: string, temperature: number): Promise<LlmReport> {
    const report = this.completer
      ? {
          text: await this.completer(system, user, temperature),
          usage: null,
          provider: this.config.provider,
          model: this.config.model,
        }
      : await completeWithLlm(this.llm?.(), this.config, system, user, temperature)
    this.addRunUsage(report.usage)
    const detail = report.usage ? usageDetail(report.usage, this.now()) : 'usage=missing'
    this.pushLog(`info llm usage ${detail}`)
    return report
  }

  private foldRunMeter(now = this.now()): void {
    if (!this.danmuEnabled || this.runMeterAt === 0) return
    const delta = now - this.runMeterAt
    if (delta > 0) this.runActiveMs += delta
    this.runMeterAt = now
  }

  private displayedRunStart(now = this.now()): number {
    this.foldRunMeter(now)
    return now - this.runActiveMs
  }

  private addRunUsage(usage: TokenUsage | null): void {
    if (!usage || !this.danmuEnabled) return
    this.runTokens = this.runTokens.plus(usage.totalTokens)
    this.runCostCny = this.runCostCny.plus(flashCny(usage, this.now()))
    this.runCacheHitTokens = this.runCacheHitTokens.plus(usage.cacheReadTokens)
    this.runPromptTokens = this.runPromptTokens.plus(usage.inputTokens).plus(usage.cacheReadTokens)
    this.runCalls += 1
  }

  updateConfig(input: unknown): GuardConfig {
    this.config = sanitizeConfig(input, this.config)
    this.storeConfig()
    return this.config
  }

  private storeConfig(): void {
    this.db.saveConfig(this.config)
    if (this.owner && this.presetId) this.owner.onWorkerConfig(this.presetId, this.config, this)
  }

  onWorkerConfig(presetId: string, config: GuardConfig, source: Runtime): void {
    const preset = this.presets.find((item) => item.id === presetId)
    if (!preset) return
    preset.config = sanitizeConfig(config)
    this.persistRegistry()
    for (const instance of this.instances) {
      if (instance.presetId !== presetId) continue
      const worker = this.workers.get(instance.id)
      if (!worker || worker === source) continue
      worker.replaceConfig(preset.config)
      worker.db.saveConfig(preset.config)
    }
  }

  replaceConfig(next: GuardConfig): void {
    this.config = next
  }

  private pushLog(line: string): void {
    const stamp = new Date(this.now()).toLocaleString()
    this.logs.push(`${stamp} ${line}`)
    if (this.logs.length > 500) this.logs.splice(0, this.logs.length - 500)
  }

  runtimeAction(action: string): { ok: boolean; message: string } {
    if (
      !this.owner &&
      this.instances.length > 0 &&
      (action === 'connect-danmu' || action === 'disconnect-danmu' || action === 'reconnect-danmu')
    ) {
      this.reviveWorkers()
      for (const worker of this.workers.values()) worker.runtimeAction(action)
      return { ok: true, message: action }
    }
    if (action === 'connect-danmu') {
      this.danmuEnabled = true
      if (this.runMeterAt === 0) this.runMeterAt = this.now()
      this.reconnectAt = null
      this.pushLog('开始连接直播间弹幕')
      return { ok: true, message: 'connecting' }
    }
    if (action === 'disconnect-danmu') {
      this.foldRunMeter()
      this.danmuEnabled = false
      this.runMeterAt = 0
      this.danmuPerMin = 0
      this.collectorStatus = 'idle'
      this.reconnectAt = null
      this.pushLog('断开直播间弹幕')
      return { ok: true, message: 'idle' }
    }
    if (action === 'reconnect-danmu') {
      if (!this.danmuEnabled) return { ok: false, message: 'idle' }
      this.reconnectNonce += 1
      this.reconnectAt = null
      this.collectorStatus = 'reconnecting'
      this.pushLog('立即重新连接直播间弹幕')
      return { ok: true, message: 'reconnecting' }
    }
    if (action === 'enable-auto-ban') {
      const result = arm(this.gov)
      if (!result.ok) {
        this.pushLog('熔断中，不能启用自动禁言')
        return { ok: false, message: 'circuit open' }
      }
      this.gov = result.snapshot
      this.db.saveGov(this.gov)
      this.config = sanitizeConfig({ ...this.config, auto_ban_enabled: true }, this.config)
      this.storeConfig()
      this.permissionQueued = true
      this.startBanPermissionCheck()
      this.pushLog('已启用自动禁言')
      return { ok: true, message: 'auto ban on' }
    }
    if (action === 'disable-auto-ban') {
      this.gov = disarm(this.gov)
      this.db.saveGov(this.gov)
      this.config = sanitizeConfig({ ...this.config, auto_ban_enabled: false }, this.config)
      this.storeConfig()
      this.invalidateBanPermission()
      this.banPermission = 'unknown'
      this.pushLog('已禁用自动禁言')
      return { ok: true, message: 'auto ban off' }
    }
    if (action === 'recheck-ban-permission') {
      if (!this.config.auto_ban_enabled) return { ok: false, message: 'auto ban off' }
      this.permissionQueued = true
      this.startBanPermissionCheck()
      this.pushLog('重新检测直播间管理权限')
      return { ok: true, message: 'checking' }
    }
    if (action === 'arm') {
      const result = arm(this.gov)
      this.gov = result.snapshot
      this.db.saveGov(this.gov)
      return result.ok ? { ok: true, message: 'armed' } : { ok: false, message: 'circuit open' }
    }
    if (action === 'disarm') {
      this.gov = disarm(this.gov)
      this.db.saveGov(this.gov)
      return { ok: true, message: 'idle' }
    }
    if (action === 'reset-circuit') {
      this.gov = resetCircuit(this.gov)
      this.db.saveGov(this.gov)
      return { ok: true, message: 'idle' }
    }
    if (action.startsWith('ignore-alert:')) {
      const msgId = action.slice('ignore-alert:'.length).slice(0, 128)
      const ok = this.db.ignoreAlert(this.roomId(), msgId)
      if (!ok) return { ok: false, message: 'missing alert' }
      this.pushLog(`已忽略告警 ${msgId}`)
      return { ok: true, message: 'ignored' }
    }
    if (action === 'confirm-account') {
      const ok = this.sessions.confirmPending()
      if (!ok) return { ok: false, message: 'nothing pending' }
      this.gov = { ...this.gov, selfCheckAt: 0, selfCheckOk: false }
      this.db.saveGov(this.gov)
      return { ok: true, message: 'switched' }
    }
    return { ok: false, message: 'unknown action' }
  }

  async banUser(uid: BiliId, duration: BanDuration = { kind: 'session' }): Promise<{ ok: boolean; message: string }> {
    return this.moderate('ban', uid, duration)
  }

  async unbanUser(uid: BiliId): Promise<{ ok: boolean; message: string }> {
    return this.moderate('unban', uid)
  }

  getBanPolicy(anchorUid: BiliId): { ok: boolean; message: string; policy: string; usingDefault: boolean } {
    if (this.owner) return this.owner.getBanPolicy(anchorUid)
    if (!isPositiveId(anchorUid)) return { ok: false, message: 'uid 必须是正整数。', policy: '', usingDefault: true }
    const matches = this.presets.filter((preset) => preset.config.anchor_uid === anchorUid)
    if (matches.length === 0) return { ok: false, message: '没有这个主播的预设', policy: '', usingDefault: true }
    const stored = matches.map((preset) => renamePolicyLevels(preset.config.ban_policy).trim()).find((policy) => policy !== '') ?? ''
    if (stored === '') return { ok: true, message: '使用默认尺度', policy: effectivePolicy(''), usingDefault: true }
    return { ok: true, message: '已保存的尺度', policy: stored, usingDefault: false }
  }

  setBanPolicy(anchorUid: BiliId, policy: string): { ok: boolean; message: string } {
    if (this.owner) return this.owner.setBanPolicy(anchorUid, policy)
    if (!isPositiveId(anchorUid)) return { ok: false, message: 'uid 必须是正整数。' }
    const matches = this.presets.filter((preset) => preset.config.anchor_uid === anchorUid)
    if (matches.length === 0) return { ok: false, message: '没有这个主播的预设' }
    const next = renamePolicyLevels(policy).trim()
    for (const preset of matches) {
      preset.config = sanitizeConfig({ ...preset.config, ban_policy: next })
      for (const instance of this.instances) {
        if (instance.presetId !== preset.id) continue
        this.workers.get(instance.id)?.applyPreset(preset)
      }
    }
    this.persistRegistry()
    return { ok: true, message: '已更新禁言策略' }
  }

  getCurrentBanPolicy(): { ok: boolean; message: string; policy: string; usingDefault: boolean } {
    if (this.owner) return this.owner.getCurrentBanPolicy()
    const running = this.anchorChoices(true)
    if (running.length === 1) return this.getBanPolicy(running[0] ?? '')
    if (running.length > 1) return this.listPolicies(running, '当前有多个正在监控的主播')
    const saved = this.anchorChoices(false)
    if (saved.length === 1) return this.getBanPolicy(saved[0] ?? '')
    if (saved.length > 1) return this.listPolicies(saved, '没有正在监控的实例，下面是已保存的主播规则')
    return { ok: false, message: '还没有主播预设', policy: '', usingDefault: true }
  }

  async saveBanPolicy(anchorUid: BiliId, policy: string): Promise<PolicyWrite> {
    if (this.owner) return this.owner.saveBanPolicy(anchorUid, policy)
    const polished = await this.polishPolicy(policy)
    const saved = this.setBanPolicy(anchorUid, polished ?? policy)
    if (!saved.ok) return { ok: false, message: saved.message, policy: '' }
    const stored = this.getBanPolicy(anchorUid)
    return {
      ok: true,
      message: polished ? '已更新并整理禁言规则' : '已更新禁言规则。整理没有得到可保存的文本，保留了整理前的内容。',
      policy: stored.policy,
    }
  }

  async operateBanPolicy(anchorUid: BiliId, instruction: string): Promise<PolicyWrite> {
    if (this.owner) return this.owner.operateBanPolicy(anchorUid, instruction)
    const current = this.getBanPolicy(anchorUid)
    if (!current.ok) return { ok: false, message: current.message, policy: '' }
    const request = instruction.replace(/SESSDATA|bili_jct|\btoken\b/gi, '[redacted]').trim().slice(0, 2000)
    if (request === '') return { ok: false, message: '请说明要怎么修改规则。', policy: current.policy }
    let edited = ''
    try {
      edited = acceptPolicy(await this.complete(OPERATE_SYSTEM, operatePrompt(current.policy, request, this.anchorProfile(anchorUid)), 0.2)) ?? ''
    } catch (error) {
      const message = error instanceof Error ? error.message : '模型不可用'
      return { ok: false, message, policy: current.policy }
    }
    if (edited === '') return { ok: false, message: '没有改成可用的规则，原规则保持不变。', policy: current.policy }
    return this.saveBanPolicy(anchorUid, edited)
  }

  async previewBanPolicy(policy: string, instruction: string, profile: string, mode: 'instruction' | 'profile' = 'instruction'): Promise<PolicyWrite> {
    if (this.owner) return this.owner.previewBanPolicy(policy, instruction, profile, mode)
    const current = typeof policy === 'string' ? policy : ''
    const background = profile.replace(/SESSDATA|bili_jct|\btoken\b/gi, '[redacted]').trim().slice(0, 2000)
    if (mode === 'profile') {
      if (background === '') return { ok: false, message: '请先填写主播基本信息。', policy: '' }
      try {
        const edited = acceptPolicy(await this.complete(ADAPT_SYSTEM, adaptPrompt(current, background), 0.2)) ?? ''
        if (edited === '') return { ok: false, message: '没有改成可用的规则。', policy: '' }
        return { ok: true, message: '已生成新尺度', policy: edited }
      } catch (error) {
        const message = error instanceof Error ? error.message : '模型不可用'
        return { ok: false, message, policy: '' }
      }
    }
    const request = instruction.replace(/SESSDATA|bili_jct|\btoken\b/gi, '[redacted]').trim().slice(0, 2000)
    if (request === '') return { ok: false, message: '请说明要怎么修改规则。', policy: '' }
    try {
      const system = background === '' ? OPERATE_SYSTEM : `${OPERATE_SYSTEM}\n${ADDRESS_NOTE}`
      const edited = acceptPolicy(await this.complete(system, operatePrompt(current, request, profile, background !== ''), 0.2)) ?? ''
      if (edited === '') return { ok: false, message: '没有改成可用的规则。', policy: '' }
      return { ok: true, message: '已生成新尺度', policy: edited }
    } catch (error) {
      const message = error instanceof Error ? error.message : '模型不可用'
      return { ok: false, message, policy: '' }
    }
  }

  async tidyBanPolicy(anchorUid: BiliId | null): Promise<PolicyWrite> {
    if (this.owner) return this.owner.tidyBanPolicy(anchorUid)
    const uid = anchorUid && isPositiveId(anchorUid) ? anchorUid : this.singleAnchor()
    if (typeof uid !== 'string') return { ok: false, message: uid.message, policy: '' }
    const current = this.getBanPolicy(uid)
    if (!current.ok) return { ok: false, message: current.message, policy: '' }
    const polished = await this.polishPolicy(current.policy)
    if (!polished) return { ok: false, message: '整理没有得到可保存的文本，规则未改。', policy: current.policy }
    const saved = this.setBanPolicy(uid, polished)
    if (!saved.ok) return { ok: false, message: saved.message, policy: current.policy }
    return { ok: true, message: '已整理禁言规则', policy: this.getBanPolicy(uid).policy }
  }

  async handleAlert(msgId: string, op: 'ban' | 'ignore', duration: BanDuration = { kind: 'session' }): Promise<AlertActResult> {
    return this.handleAlerts([msgId], op, duration)
  }

  async handleAlerts(
    msgIds: string[],
    op: 'ban' | 'ignore',
    duration: BanDuration = { kind: 'session' },
    draft = true,
  ): Promise<AlertActResult> {
    const ids = [...new Set(msgIds.map((id) => id.slice(0, 128)).filter((id) => id !== ''))].slice(0, 40)
    if (ids.length === 0) return { ok: false, message: '没有选中告警', draft: '', appliedIds: [] }
    const appliedIds: string[] = []
    const texts: string[] = []
    let failure = ''
    for (const id of ids) {
      const applied = await this.applyAlert(id, op, duration)
      if (!applied.ok) {
        if (failure === '') failure = applied.message
        continue
      }
      appliedIds.push(id)
      texts.push(applied.text)
    }
    const section: PolicySection = op === 'ban' ? 'BANNED' : 'IGNORE'
    const source = texts.length === 1 ? texts[0] ?? '' : texts.map((text) => text.replace(/\s+/g, ' ').trim()).filter((text) => text !== '').join('\n')
    const draftText = !draft || texts.length === 0 ? '' : await this.draftLine(section, source)
    if (failure !== '') return { ok: false, message: failure, draft: draftText, appliedIds }
    return { ok: true, message: op === 'ban' ? '已封禁' : '已忽略', draft: draftText, appliedIds }
  }

  async banDanmu(
    uid: string,
    uname: string,
    text: string,
    duration: BanDuration = { kind: 'session' },
  ): Promise<{ ok: boolean; message: string; draft: string }> {
    const cleanText = text.replace(/SESSDATA|bili_jct|\btoken\b/gi, '[redacted]').slice(0, 200)
    const cleanName = uname.replace(/SESSDATA|bili_jct|\btoken\b/gi, '[redacted]').slice(0, 64)
    const result = await this.moderate('ban', uid, duration, { text: cleanText, uname: cleanName })
    if (!result.ok) return { ok: false, message: result.message, draft: '' }
    return { ok: true, message: result.message, draft: await this.draftLine('BANNED', cleanText) }
  }

  async releaseBan(uid: string, text: string): Promise<{ ok: boolean; message: string; draft: string }> {
    const result = await this.unbanUser(uid)
    if (!result.ok) return { ok: false, message: result.message, draft: '' }
    return { ok: true, message: result.message, draft: await this.draftLine('IGNORE', text.slice(0, 200)) }
  }

  async draftPolicy(section: PolicySection, text: string): Promise<{ ok: boolean; draft: string }> {
    return { ok: true, draft: await this.draftLine(section, text.slice(0, 200)) }
  }

  async saveAlertPolicy(msgIds: string[], section: PolicySection, line: string): Promise<{ ok: boolean; message: string }> {
    const ids = [...new Set(msgIds.map((id) => id.slice(0, 128)).filter((id) => id !== ''))].slice(0, 40)
    const sentence = line.replace(/\s+/g, ' ').trim().slice(0, 400)
    if (section === 'BANNED' && sentence !== '') {
      for (const id of ids) this.db.setBanReason(id, sentence)
    }
    if (sentence === '') return { ok: true, message: 'empty' }
    const next = await this.rewritePolicy(section, sentence)
    const saved = await this.saveBanPolicy(this.anchorUid(), next)
    return { ok: saved.ok, message: saved.message }
  }

  private async applyAlert(msgId: string, op: 'ban' | 'ignore', duration: BanDuration): Promise<{ ok: boolean; message: string; text: string }> {
    const alert = this.db.openAlert(this.roomId(), msgId.slice(0, 128))
    if (!alert) return { ok: false, message: '告警不存在或已经处理', text: '' }
    if (op === 'ignore') {
      this.db.ignoreAlert(this.roomId(), alert.msgId)
      this.pushLog(`已忽略告警 ${alert.uid}`)
      return { ok: true, message: 'ignored', text: alert.text }
    }
    const session = this.sessions.load().execution
    const roomId = this.roomId()
    if (!session || !isPositiveId(roomId)) return { ok: false, message: '没有执行账号或房间号，不能操作。', text: '' }
    const result = await sendBan({
      fetchImpl: this.fetchImpl,
      roomId,
      uid: alert.uid,
      text: alert.text,
      csrf: session.cookies.bili_jct,
      cookieHeader: cookieHeader(session),
      duration,
    })
    const described = describeModeration('ban', alert.uid, result)
    this.db.insertBan({
      liveKey: this.liveKeyCache.key || `room:${roomId}:manual`,
      uid: alert.uid,
      verdictId: null,
      status: result.kind,
      detail: result.code === null ? '' : String(result.code),
      createdAt: this.now(),
      text: alert.text,
      reason: '',
      uname: alert.uname,
      msgId: alert.msgId,
    })
    if (!described.ok) {
      this.pushLog(described.message)
      return { ok: false, message: described.message, text: '' }
    }
    this.db.markMessages([alert.msgId], 'manual', handlingResultOf(duration))
    this.pushLog(`${described.message}，${durationLabel(duration)}`)
    return { ok: true, message: described.message, text: alert.text }
  }

  private async draftLine(section: PolicySection, text: string): Promise<string> {
    try {
      return clipDraft(await this.complete(DRAFT_SYSTEM, draftPrompt(section, text), 0.2))
    } catch {
      return ''
    }
  }

  private async rewritePolicy(section: PolicySection, line: string): Promise<string> {
    try {
      const raw = await this.complete(MERGE_SYSTEM, mergePrompt(this.config.ban_policy, section, line), 0.2)
      const accepted = acceptMerged(raw)
      if (accepted) return accepted
    } catch {
      /* 模型没有整理成功时，直接把这句补进对应段 */
    }
    return insertPolicyLine(this.config.ban_policy, section, line)
  }

  private async polishPolicy(policy: string): Promise<string | null> {
    const current = effectivePolicy(policy)
    try {
      const accepted = acceptPolicy(await this.complete(TIDY_SYSTEM, tidyPrompt(current), 0.1))
      if (accepted && keepsSectionText(current, accepted)) return accepted
    } catch {
      /* 整理失败时保留这次操作已经得到的文本 */
    }
    return null
  }

  private anchorProfile(anchorUid: BiliId): string {
    return this.presets
      .filter((preset) => preset.config.anchor_uid === anchorUid)
      .map((preset) => preset.config.anchor_profile.trim())
      .find((profile) => profile !== '') ?? ''
  }

  private anchorChoices(runningOnly: boolean): BiliId[] {
    const source = runningOnly
      ? this.instances.flatMap((instance) => {
          const preset = this.presets.find((item) => item.id === instance.presetId)
          return preset ? [preset.config.anchor_uid] : []
        })
      : this.presets.map((preset) => preset.config.anchor_uid)
    const ids: BiliId[] = []
    for (const uid of source) {
      if (!isPositiveId(uid) || ids.includes(uid)) continue
      ids.push(uid)
    }
    return ids
  }

  private singleAnchor(): BiliId | { message: string } {
    const running = this.anchorChoices(true)
    if (running.length === 1) return running[0] ?? { message: '还没有主播预设' }
    if (running.length > 1) return { message: `当前有多个主播，请指定 UID：${running.join('、')}` }
    const saved = this.anchorChoices(false)
    if (saved.length === 1) return saved[0] ?? { message: '还没有主播预设' }
    if (saved.length > 1) return { message: `请指定主播 UID：${saved.join('、')}` }
    return { message: '还没有主播预设' }
  }

  private listPolicies(anchors: BiliId[], message: string): { ok: boolean; message: string; policy: string; usingDefault: boolean } {
    const parts = anchors.map((uid) => {
      const preset = this.presets.find((item) => item.config.anchor_uid === uid)
      const item = this.getBanPolicy(uid)
      const title = `${preset?.anchorName || '主播'} ${uid}`
      return `${title}\n${item.ok ? item.policy : item.message}`
    })
    return { ok: true, message, policy: parts.join('\n\n'), usingDefault: false }
  }

  private migratePolicies(): void {
    let changed = false
    for (const preset of this.presets) {
      const next = renamePolicyLevels(preset.config.ban_policy)
      if (next === preset.config.ban_policy) continue
      preset.config = { ...preset.config, ban_policy: next }
      changed = true
    }
    if (changed) this.persistRegistry()
  }

  private async moderate(
    op: 'ban' | 'unban',
    uid: BiliId,
    duration: BanDuration = { kind: 'session' },
    spoken?: { text: string; uname: string },
  ): Promise<{ ok: boolean; message: string }> {
    if (!isPositiveId(uid)) return { ok: false, message: 'uid 必须是正整数。' }
    const session = this.sessions.load().execution
    const roomId = this.roomId()
    if (!session || !isPositiveId(roomId)) return { ok: false, message: '没有执行账号或房间号，不能操作。' }
    const note = spoken?.text.slice(0, 200) ?? ''
    const name = spoken?.uname.slice(0, 64) ?? ''
    const result = op === 'ban'
      ? await sendBan({
          fetchImpl: this.fetchImpl,
          roomId,
          uid,
          text: note,
          csrf: session.cookies.bili_jct,
          cookieHeader: cookieHeader(session),
          duration,
        })
      : await sendUnban({
          fetchImpl: this.fetchImpl,
          roomId,
          uid,
          csrf: session.cookies.bili_jct,
          cookieHeader: cookieHeader(session),
        })
    if (op === 'ban') {
      const alert = this.db.latestOpenAlert(roomId, uid)
      this.db.insertBan({
        liveKey: this.liveKeyCache.key || `room:${roomId}:manual`,
        uid,
        verdictId: null,
        status: result.kind,
        detail: result.code === null ? '' : String(result.code),
        createdAt: this.now(),
        text: note || alert?.text || '',
        reason: alert?.reason ?? '',
        uname: name || alert?.uname || '',
        msgId: alert?.msgId ?? '',
      })
      if (result.kind === 'ok' || result.kind === 'ignored') {
        this.db.markOpenAlerts(roomId, uid, 'manual', handlingResultOf(duration))
      }
    }
    const described = describeModeration(op, uid, result)
    const message = op === 'ban' ? `${described.message}，${durationLabel(duration)}` : described.message
    this.pushLog(message)
    return { ok: described.ok, message }
  }

  async roomBanPage(page: number): Promise<SilentPage> {
    const result = await this.loadSilentPage(page, ROOM_PAGE_SIZE)
    return { ...result, rows: result.rows.map((row) => this.withPrior(row)) }
  }

  async roomBanScan(page: number, query: string): Promise<{ ok: boolean; message: string; rows: Array<RoomBan & { prior: PriorDanmu[] }>; hasMore: boolean; page: number }> {
    const result = await this.loadSilentPage(page, SCAN_PAGE_SIZE)
    if (!result.ok) return { ok: false, message: result.message, rows: [], hasMore: false, page: result.page }
    return {
      ok: true,
      message: '',
      rows: result.rows.filter((row) => matchesBan(row, query)).map((row) => this.withPrior(row)),
      hasMore: result.page < result.totalPage,
      page: result.page,
    }
  }

  private withPrior<T extends { uid: string; text: string }>(row: T): T & { prior: PriorDanmu[] } {
    return { ...row, prior: this.db.latestPrior(this.roomId(), row.uid, row.text) }
  }

  private async loadSilentPage(page: number, pageSize: number): Promise<SilentPage> {
    const session = this.sessions.load().execution
    const roomId = this.roomId()
    if (!session || !isPositiveId(roomId)) {
      return { ok: false, message: '没有执行账号或房间号', rows: [], total: 0, totalPage: 0, page: 1 }
    }
    return fetchSilentPage({
      fetchImpl: this.fetchImpl,
      roomId,
      page,
      pageSize,
      csrf: session.cookies.bili_jct,
      cookieHeader: cookieHeader(session),
    })
  }

  async spotCheck(count: number): Promise<{
    ok: boolean
    message: string
    rows: SpotRow[]
    usage: TokenUsage | null
    costCny: number | null
    peak: boolean
    sampled: number
  }> {
    const sample = latestDanmu(this.recentDanmu, count).map((item, index) => ({
      msgId: String(index + 1),
      uid: item.uid,
      uname: item.uname,
      text: item.text,
    }))
    if (sample.length === 0) {
      return { ok: false, message: '运行时里还没有弹幕', rows: [], usage: null, costCny: null, peak: false, sampled: 0 }
    }
    logInfo(`info spot check count=${sample.length}`)
    let report: LlmReport
    try {
      report = await this.completeReport(
        reviewPrompt(this.config.ban_policy),
        userPrompt(sample.map((item) => ({ msg_id: item.msgId, text: item.text }))),
        this.config.temperature,
      )
    } catch (error) {
      const message = error instanceof Error ? error.message : '模型不可用'
      logInfo(attachHint('ds', `warn spot check failed ${message.replace(/SESSDATA|bili_jct|\btoken\b/gi, '[redacted]')}`))
      return { ok: false, message: '模型没有返回', rows: [], usage: null, costCny: null, peak: false, sampled: sample.length }
    }
    const cost = report.usage ? flashCost(report.usage, this.now()) : null
    return {
      ok: true,
      message: '',
      rows: spotRows(sample, report.text),
      usage: report.usage,
      costCny: cost ? cost.cny : null,
      peak: cost ? cost.peak : false,
      sampled: sample.length,
    }
  }

  async adminCommand(command: string, history: AdminTurn[]): Promise<{ reply: string }> {
    const text = command.trim().slice(0, 2000)
    if (text === '') return { reply: '请输入命令。' }
    logInfo(`info admin command chars=${text.length} history=${history.length}`)
    let raw = ''
    try {
      raw = await this.complete(adminSystem(this.config.ban_policy), adminMessages(history, text).map((item) => `${item.role}: ${item.content}`).join('\n'), 0.2)
    } catch (error) {
      const message = error instanceof Error ? error.message : '模型不可用'
      logInfo(attachHint('ds', `warn admin command failed ${message.replace(/SESSDATA|bili_jct|\btoken\b/gi, '[redacted]')}`))
      return { reply: message }
    }
    const parsed = parseAdminReply(raw)
    const notes: string[] = []
    for (const action of parsed.actions) {
      const result = action.op === 'ban' ? await this.banUser(action.uid, action.duration) : await this.unbanUser(action.uid)
      notes.push(result.message)
    }
    if (parsed.policy) notes.push(await this.runPolicyCommand(parsed.policy))
    return { reply: notes.length === 0 ? parsed.reply : `${parsed.reply}\n${notes.join('\n')}` }
  }

  private async runPolicyCommand(policy: { op: 'get' | 'operate' | 'tidy'; instruction: string }): Promise<string> {
    const anchor = this.anchorUid()
    if (!isPositiveId(anchor)) return '当前标签页没有主播，不能操作禁言规则。'
    if (policy.op === 'get') {
      const got = this.getBanPolicy(anchor)
      return got.ok ? `${got.message}\n${got.policy}` : got.message
    }
    if (policy.op === 'operate') {
      const result = await this.operateBanPolicy(anchor, policy.instruction)
      return result.ok ? `${result.message}\n${result.policy}` : result.message
    }
    const result = await this.tidyBanPolicy(anchor)
    return result.ok ? `${result.message}\n${result.policy}` : result.message
  }

  async hydrateBanNames(payload: StatsPayload): Promise<void> {
    for (const item of this.recentDanmu) {
      if (item.uname) this.nameCache.set(item.uid, { name: item.uname, at: this.now() })
    }
    const missing = [...new Set([...payload.bansSession, ...payload.bansRoom].filter((row) => row.uname === '').map((row) => row.uid))]
    await Promise.all(missing.map((uid) => this.rememberName(uid)))
    const apply = <T extends { uid: BiliId; uname: string }>(row: T): T => {
      if (row.uname) return row
      const name = this.nameCache.get(row.uid)?.name ?? ''
      return name ? { ...row, uname: name } : row
    }
    payload.bansSession = payload.bansSession.map(apply)
    payload.bansRoom = payload.bansRoom.map(apply)
  }

  private async rememberName(uid: BiliId): Promise<void> {
    const cached = this.nameCache.get(uid)
    if (cached && (cached.name !== '' || this.now() - cached.at < 60_000)) return
    try {
      const response = await this.fetchImpl(`https://api.bilibili.com/x/web-interface/card?mid=${uid}`, {
        headers: {
          'user-agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/127.0.0.0 Safari/537.36',
          referer: 'https://www.bilibili.com/',
        },
        signal: AbortSignal.timeout(4000),
      })
      const body = (await response.json()) as { data?: { card?: { name?: unknown } } }
      const name = typeof body.data?.card?.name === 'string' ? body.data.card.name.slice(0, 64) : ''
      this.nameCache.set(uid, { name, at: this.now() })
    } catch {
      this.nameCache.set(uid, { name: '', at: this.now() })
    }
  }

  snapshot(): StatsPayload {
    this.ensureBanPermissionCheck()
    const session = this.sessions.load()
    const counts = this.db.counts()
    const minute = minuteOf(this.now())
    return {
      port: this.port,
      ready: this.port !== null,
      overview: {
        roomId: this.roomId(),
        anchorUid: this.anchorUid(),
        executionUid: session.execution?.loginUid ?? null,
        liveKey: this.liveKeyCache.key,
        phase: this.gov.phase,
        effectiveBanEnabled: effectiveBanEnabled(this.gov),
        autoBanEnabled: this.config.auto_ban_enabled,
        banPermission: this.config.auto_ban_enabled ? this.banPermission : 'unknown',
        queueDepth: this.queue.depth,
        collector: this.collectorStatus,
        collectorLabel: collectorLabel(this.collectorStatus),
        danmuEnabled: this.danmuEnabled,
        rawCount: counts.raw,
        verdictCount: counts.verdicts,
        suppressedCount: counts.suppressed,
        sentCount: counts.sent,
        quotaRemaining: quotaRemaining(this.gov, this.config.ban_rate_limit_per_min, minute),
        quotaLimit: this.config.ban_rate_limit_per_min,
        roomConflict: this.conflict,
        liveState: this.liveState,
        apiConnected: this.apiConnected,
        model: this.config.model.trim() || this.activeModel,
        danmuPerMin: this.danmuPerMin,
        sessionBanCount: this.db.countSessionBans(this.liveKeyCache.key),
        runTokens: this.runTokens.toNumber(),
        runStartedAt: this.displayedRunStart(),
        runCostCny: this.runCostCny.toNumber(),
        runCacheHitTokens: this.runCacheHitTokens.toNumber(),
        runPromptTokens: this.runPromptTokens.toNumber(),
        runCalls: this.runCalls,
        roomBanTick: this.roomBanTick,
        roomBanComplete: this.roomBanComplete,
        reconnectAt: this.reconnectAt,
      },
      bansSession: this.liveKeyCache.key ? this.db.listBans({ liveKey: this.liveKeyCache.key }) : [],
      bansRoom: this.db.listBans({ roomId: this.roomId() }),
      alertDanmu: this.db.listAlertDanmu(this.roomId(), 40),
      handledDanmu: this.db.listHandledDanmu(this.roomId(), 40).map((row) => {
        const handling = row.handling || (row.verdict === 'BANNED' ? 'auto' : '')
        const handlingResult = row.handlingResult || (row.verdict === 'BANNED' ? 'session' : '')
        return {
          ...row,
          handling,
          handlingResult,
          handlingLabel: handlingModeLabel(handling),
          resultLabel: handlingResultLabel(handlingResult),
        }
      }),
      config: this.config,
      alerts: this.db.listAlerts(),
      removedHighUsers: this.db.removedHighUsers(),
      ratioUsers: this.db.ratioUsers(),
      verdicts: this.db.recentVerdicts(),
      logs: this.logs.slice(),
      recentDanmu: this.recentDanmu.slice(),
      danmuDropped: this.danmuDropped,
      pending: session.pending
        ? { loginUid: session.pending.loginUid, roomId: session.pending.roomId, anchorUid: session.pending.anchorUid }
        : null,
    }
  }

  exportJsonl(): string {
    return this.db
      .exportVerdicts()
      .map((row) =>
        JSON.stringify({
          id: row.id,
          live_key: row.liveKey,
          uid: row.uid,
          verdict: row.verdict,
          confidence: row.confidence,
          category: row.category,
          source: row.source,
          reason: row.reason,
          msg_ids: row.msgIds,
          created_at: row.createdAt,
        }),
      )
      .join('\n')
  }

  explainMissingTarget(): string {
    const slot = this.sessions.load().execution
    if (!slot) return '没有执行账号，session.execution 为空'
    if (this.owner && !isPositiveId(this.fixedRoomId)) {
      return `实例房间号无效 fixedRoom=${this.fixedRoomId || '空'} uid=${slot.loginUid} anchor=${slot.anchorUid || '空'}`
    }
    const roomId = this.owner ? this.fixedRoomId : slot.roomId || this.lookedRoom
    if (!isPositiveId(roomId)) {
      return `房间号无效 slotRoom=${slot.roomId || '空'} lookedRoom=${this.lookedRoom || '空'} fixedRoom=${this.fixedRoomId || '空'} uid=${slot.loginUid} anchor=${slot.anchorUid || '空'}`
    }
    return '没有房间或登录态'
  }

  liveTarget(): LiveTarget | null {
    const slot = this.sessions.load().execution
    if (!slot) return null
    if (this.owner) {
      if (!isPositiveId(this.fixedRoomId)) return null
      return {
        roomId: this.fixedRoomId,
        slot: { ...slot, roomId: this.fixedRoomId, anchorUid: this.config.anchor_uid },
      }
    }
    const roomId = slot.roomId || this.lookedRoom
    if (!isPositiveId(roomId)) return null
    return { roomId, slot: { ...slot, roomId } }
  }

  ensureCollector(): () => void {
    if (this.collectorStop) return this.collectorStop
    const controller = new AbortController()
    const task = runCollector({
      signal: controller.signal,
      target: () => this.liveTarget(),
      port: () => this.owner?.port ?? this.port,
      post: (messages, target) => (this.owner ? this.postLocal(messages) : this.postBatch(messages, target)),
      enabled: () => this.danmuEnabled,
      nudge: () => this.reconnectNonce,
      missingTarget: () => this.explainMissingTarget(),
      onRetryAt: (at) => {
        this.reconnectAt = at
      },
      onStatus: (status) => {
        if (status === this.collectorStatus) return
        this.collectorStatus = status
        this.pushLog(collectorLabel(status))
      },
      onLog: (line) => {
        this.pushLog(line)
      },
      onDanmu: (message) => {
        appendCapped(this.recentDanmu, {
          uid: message.uid,
          uname: message.uname,
          text: message.text,
          ts: message.ts,
          ...(message.medalLevel === undefined ? {} : { medalLevel: message.medalLevel }),
        }, 200)
      },
      onDrop: () => {
        this.danmuDropped += 1
      },
      onRoomBlock: (payload) => {
        const row = parseRoomBlock(payload)
        if (!row) return
        this.roomBanTick += 1
        this.roomBanComplete = row.complete
      },
    }).catch(() => {
      this.collectorStatus = 'error'
    })
    this.collectorStop = () => {
      controller.abort()
      void task
    }
    return this.collectorStop
  }

  attachCollector(): () => void {
    if (this.owner) return this.ensureCollector()
    this.collectorsAttached = true
    this.reviveWorkers()
    if (this.instances.length === 0) this.ensureCollector()
    return () => {
      this.collectorsAttached = false
      this.collectorStop?.()
      this.collectorStop = null
      for (const worker of this.workers.values()) {
        worker.collectorStop?.()
        worker.collectorStop = null
      }
    }
  }

  private async postLocal(messages: IncomingDanmu[]): Promise<boolean> {
    const result = await this.handleBatch(messages)
    return result.status === 200
  }

  private async postBatch(messages: IncomingDanmu[], target: LiveTarget): Promise<boolean> {
    if (this.port === null) return false
    try {
      const response = await fetch(`http://127.0.0.1:${this.port}/api/v1/barrage/batch`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'X-Plugin-Token': target.slot.cookies.bili_jct,
        },
        body: JSON.stringify({
          messages: messages.map((item) => ({
            msg_id: item.msg_id,
            uid: item.uid,
            uname: item.uname,
            text: item.text,
            ts: item.ts,
            is_admin: item.isAdmin,
            is_guard: item.isGuard,
            emoticon_only: item.emoticonOnly,
          })),
        }),
      })
      return response.status === 200
    } catch {
      return false
    }
  }

  async listen(ports: readonly number[] = SYNC_PORTS): Promise<number | null> {
    if (this.server) return this.port
    const server = createServer((request, response) => {
      handleRequest(this, request, response)
    })
    for (const port of ports) {
      try {
        await new Promise<void>((resolve, reject) => {
          const onError = (error: NodeJS.ErrnoException) => {
            server.off('listening', onListening)
            reject(error)
          }
          const onListening = () => {
            server.off('error', onError)
            resolve()
          }
          server.once('error', onError)
        server.once('listening', onListening)
        server.listen(port, host)
      })
      const address = server.address()
      const bound = typeof address === 'object' && address ? address.port : port
      this.server = server
      this.port = bound
      this.reviveWorkers()
      this.startMeters()
      return bound
      } catch (error) {
        const code = error instanceof Error && 'code' in error ? String(error.code) : ''
        if (code !== 'EADDRINUSE') logInfo(`bind failed ${code}`)
      }
    }
    server.close()
    this.port = null
    return null
  }

  beginMeters(): void {
    this.startMeters()
  }

  private startMeters(): void {
    if (this.meterTimer) return
    const tick = () => {
      void this.refreshMeters()
    }
    tick()
    this.meterTimer = setInterval(tick, 10_000)
  }

  private async refreshMeters(): Promise<void> {
    if (this.stopped) return
    const roomId = this.roomId()
    this.danmuPerMin = this.danmuEnabled ? this.db.countRecentRaw(roomId, this.now() - 60_000) : 0
    if (this.stopped) return
    const key = isPositiveId(roomId) ? await fetchLiveKey(roomId, this.fetchImpl).catch(() => '') : ''
    if (this.stopped) return
    if (key !== '') this.liveKeyCache = { key, at: this.now(), roomId }
    if (key.endsWith(':offline')) this.liveState = 'off'
    else if (key.endsWith(':unknown') || key === '') this.liveState = 'unknown'
    else this.liveState = 'on'
    const llm = this.llm?.()
    const client = llm && typeof llm === 'object' ? (llm as { stream?: unknown; listProviders?: () => Promise<unknown> }) : null
    if (!client || typeof client.stream !== 'function') {
      this.apiConnected = false
      return
    }
    if (typeof client.listProviders !== 'function') {
      this.apiConnected = true
    } else {
      try {
        const listed = await client.listProviders()
        this.apiConnected = Array.isArray(listed) && listed.length > 0
      } catch {
        this.apiConnected = false
      }
    }
    if (this.stopped) return
    const configured = this.config.model.trim()
    if (configured !== '') {
      this.activeModel = configured
      return
    }
    if (!this.apiConnected) return
    try {
      this.activeModel = (await resolveLlmRoute(llm, this.config)).model
    } catch {
      this.activeModel = ''
    }
  }

  close(): void {
    if (this.stopped) return
    this.stopped = true
    for (const worker of [...this.workers.values()]) worker.close()
    this.workers.clear()
    if (this.meterTimer) clearInterval(this.meterTimer)
    if (!this.owner) setLogSink(null)
    this.collectorStop?.()
    this.server?.close()
    this.db.close()
  }

  resolve(id: string): Runtime | null {
    return this.workers.get(id) ?? null
  }

  listPresets(): PresetRecord[] {
    return this.presets.map((preset) => ({ ...preset, config: { ...preset.config, whitelist_uids: [...preset.config.whitelist_uids] } }))
  }

  async savePreset(input: unknown): Promise<{ ok: boolean; message: string; preset?: PresetRecord }> {
    const record = typeof input === 'object' && input !== null ? (input as Record<string, unknown>) : {}
    const name = typeof record.name === 'string' ? record.name.trim().slice(0, 40) : ''
    if (name === '') return { ok: false, message: '请填写预设名称' }
    const requested = typeof record.id === 'string' ? record.id : ''
    if (requested !== '' && !this.presets.some((item) => item.id === requested)) {
      return { ok: false, message: '预设不存在' }
    }
    if (this.presets.some((item) => item.name === name && item.id !== requested)) {
      return { ok: false, message: '预设名称已存在' }
    }
    const existing = this.presets.find((item) => item.id === requested)
    const config = sanitizeConfig(record, existing?.config)
    let roomId = existing?.roomId ?? ''
    let anchorName = existing?.anchorName ?? ''
    if (!existing || existing.config.anchor_uid !== config.anchor_uid) {
      roomId = (await roomIdByUid(config.anchor_uid, this.fetchImpl)) ?? ''
      anchorName = await anchorNameByUid(config.anchor_uid, this.fetchImpl)
    }
    const preset: PresetRecord = {
      id: existing?.id ?? randomUUID(),
      name,
      roomId,
      anchorName,
      config,
    }
    const index = this.presets.findIndex((item) => item.id === preset.id)
    if (index >= 0) this.presets[index] = preset
    else this.presets.push(preset)
    this.persistRegistry()
    for (const instance of this.instances) {
      if (instance.presetId !== preset.id) continue
      this.workers.get(instance.id)?.applyPreset(preset)
    }
    return { ok: true, message: 'saved', preset }
  }

  deletePreset(id: string): { ok: boolean; message: string } {
    if (!this.presets.some((item) => item.id === id)) return { ok: false, message: '预设不存在' }
    if (this.instances.some((item) => item.presetId === id)) {
      return { ok: false, message: '还有监控实例在使用这个预设' }
    }
    const index = this.presets.findIndex((item) => item.id === id)
    this.presets.splice(index, 1)
    this.persistRegistry()
    return { ok: true, message: 'deleted' }
  }

  listInstances(): InstanceView[] {
    this.reviveWorkers()
    return this.instances.map((instance) => this.instanceView(instance))
  }

  createInstance(presetId: string): { ok: boolean; message: string; instance?: InstanceView } {
    const preset = this.presets.find((item) => item.id === presetId)
    if (!preset) return { ok: false, message: '请选择预设' }
    const instance: InstanceRecord = { id: randomUUID(), presetId: preset.id }
    this.instances.push(instance)
    this.persistRegistry()
    if (this.instances.length === 1) {
      this.collectorStop?.()
      this.collectorStop = null
      this.collectorStatus = 'idle'
    }
    const worker = this.spawn(instance.id)
    this.workers.set(instance.id, worker)
    return { ok: true, message: 'created', instance: this.instanceView(instance) }
  }

  deleteInstance(id: string): { ok: boolean; message: string } {
    const index = this.instances.findIndex((item) => item.id === id)
    if (index < 0) return { ok: false, message: '实例不存在' }
    const worker = this.workers.get(id)
    worker?.close()
    this.workers.delete(id)
    this.instances.splice(index, 1)
    this.persistRegistry()
    removeInstanceDb(instanceSqlitePath(this.dataDir, id))
    return { ok: true, message: 'deleted' }
  }

  private instanceView(instance: InstanceRecord): InstanceView {
    const preset = this.presets.find((item) => item.id === instance.presetId)
    const worker = this.workers.get(instance.id)
    const roomId = worker?.roomId() || preset?.roomId || ''
    const collector = worker?.collectorStatus ?? 'idle'
    return {
      id: instance.id,
      presetId: instance.presetId,
      presetName: preset?.name ?? '',
      anchorUid: preset?.config.anchor_uid ?? '',
      anchorName: worker?.anchorName || preset?.anchorName || '',
      roomId,
      liveState: worker?.liveState ?? 'unknown',
      collector,
      collectorLabel: collectorLabel(collector),
      attentionId: worker?.db.latestAlertId(roomId) ?? 0,
    }
  }

  private loadRegistry(): void {
    const stored = readRegistry(this.registryFile)
    this.presets.splice(0, this.presets.length, ...stored.presets)
    this.instances.splice(0, this.instances.length, ...stored.instances)
  }

  private persistRegistry(): void {
    if (this.owner) return
    writeRegistry(this.registryFile, { presets: this.presets, instances: this.instances })
  }

  private reviveWorkers(): void {
    if (this.owner) return
    for (const instance of this.instances) {
      if (this.workers.has(instance.id)) continue
      this.workers.set(instance.id, this.spawn(instance.id))
    }
  }

  private spawn(instanceId: string): Runtime {
    const instance = this.instances.find((item) => item.id === instanceId)
    const preset = this.presets.find((item) => item.id === instance?.presetId)
    const worker = new Runtime({
      dataDir: this.dataDir,
      sqliteFile: instanceSqlitePath(this.dataDir, instanceId),
      sessions: this.sessions,
      config: preset?.config,
      lockConfig: true,
      roomId: preset?.roomId ?? '',
      anchorName: preset?.anchorName ?? '',
      presetId: preset?.id ?? '',
      owner: this,
      fetchImpl: this.fetchImpl,
      now: this.now,
      llm: this.llm,
      completer: this.completer,
    })
    worker.beginMeters()
    if (this.collectorsAttached) worker.ensureCollector()
    return worker
  }

  applyPreset(preset: PresetRecord): void {
    this.presetId = preset.id
    this.fixedRoomId = preset.roomId
    this.anchorName = preset.anchorName
    this.replaceConfig(sanitizeConfig(preset.config))
    this.db.saveConfig(this.config)
  }
}
