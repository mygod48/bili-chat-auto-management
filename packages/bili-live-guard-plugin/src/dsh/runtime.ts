import { createServer, type Server } from 'node:http'
import { adminMessages, adminSystem, parseAdminReply, type AdminTurn } from '../analysis/admin.ts'
import { durationLabel, describeModeration, sendBan, sendUnban, type BanDuration } from '../analysis/ban.ts'
import { setLogSink } from './redact.ts'
import { sanitizeConfig, type GuardConfig } from './config.ts'
import { BarrageDb } from '../analysis/db.ts'
import { freshFilter, handleBatch } from '../analysis/pipeline.ts'
import { appendCapped, collectorLabel, runCollector, type LiveTarget } from '../collector/collector.ts'
import { emptyGov, effectiveBanEnabled, minuteOf, quotaRemaining, arm, disarm, resetCircuit, type GovSnapshot } from '../analysis/governance.ts'
import { completeWithLlm } from '../analysis/llm.ts'
import { defaultDataDir, sessionPath, sqlitePath } from '../analysis/paths.ts'
import { fetchLiveKey, roomIdByUid } from '../analysis/room-resolve.ts'
import { logInfo } from './redact.ts'
import { cookieHeader, SessionStore } from '../analysis/session-store.ts'
import { fetchSilentPage, matchesBan, parseRoomBlock, ROOM_PAGE_SIZE, SCAN_PAGE_SIZE, type RoomBan, type SilentPage } from '../analysis/silent-list.ts'
import type { SyncPayload } from '../analysis/sync-handler.ts'
import type { IncomingDanmu } from '../collector/filter.ts'
import type { FilterState } from '../collector/filter.ts'
import { SerialGate } from '../analysis/queue.ts'
import { handleRequest } from '../analysis/http.ts'
import type { StatsPayload } from '../analysis/stats-payload.ts'
import { SYNC_PORTS } from 'bili-live-guard-typings'

const host = '127.0.0.1'

export interface RuntimeOptions {
  dataDir?: string
  config?: Partial<GuardConfig>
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
  danmuEnabled = true
  logs: string[] = []
  recentDanmu: Array<{ uid: number; uname: string; text: string; ts: number }> = []
  danmuDropped = 0
  liveState: 'unknown' | 'on' | 'off' = 'unknown'
  apiConnected = false
  danmuPerMin = 0
  private meterTimer: ReturnType<typeof setInterval> | null = null
  conflict: { extensionRoom: number; lookedUp: number } | null = null
  lookedRoom = 0
  private parseStreak = 0
  private liveKeyCache = { key: '', at: 0, roomId: 0 }
  private server: Server | null = null
  private collectorStop: (() => void) | null = null
  private stopped = false
  private roomBanTick = 0
  private roomBanComplete = false
  private readonly nameCache = new Map<number, { name: string; at: number }>()
  private readonly llm?: () => unknown
  private readonly completer?: RuntimeOptions['completer']

  constructor(options: RuntimeOptions = {}) {
    const dir = options.dataDir ?? defaultDataDir()
    this.db = new BarrageDb(sqlitePath(dir))
    this.sessions = new SessionStore(sessionPath(dir))
    this.filter = freshFilter()
    this.fetchImpl = options.fetchImpl ?? fetch
    this.now = options.now ?? Date.now
    this.llm = options.llm
    this.completer = options.completer
    const seeded = sanitizeConfig(options.config ?? {})
    this.config = this.db.loadConfig() ? sanitizeConfig(this.db.loadConfig(), seeded) : seeded
    this.gov = this.db.loadGov() ?? emptyGov(this.now())
    const streak = this.db.getState('parse_streak')
    this.parseStreak = streak ? Number(streak) || 0 : 0
    this.db.purgeRaw(this.now())
    setLogSink((line) => this.pushLog(line))
  }

  executionCsrf(): string {
    return this.sessions.load().execution?.cookies.bili_jct ?? ''
  }

  anchorUid(): number {
    return this.sessions.load().execution?.anchorUid || this.config.anchor_uid
  }

  roomId(): number {
    return this.sessions.load().execution?.roomId || this.lookedRoom
  }

  acceptSync(session: SyncPayload): void {
    const result = this.sessions.applySync(session)
    if (result.pendingSwitch) this.db.addAlert('warn', 'account_switch', '登录 UID 与当前执行账号不同，需要在统计页确认', this.now())
    void this.checkRoom().catch(() => {})
  }

  async checkRoom(): Promise<void> {
    const execution = this.sessions.load().execution
    const extensionRoom = execution?.roomId ?? 0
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
    if (roomId <= 0) return 'room:0:unknown'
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
        alert: (level, code, message) => this.db.addAlert(level, code, message, this.now()),
      },
      messages,
    )
  }

  private async complete(system: string, user: string, temperature: number): Promise<string> {
    if (this.completer) return this.completer(system, user, temperature)
    return completeWithLlm(this.llm?.(), this.config, system, user, temperature)
  }

  updateConfig(input: unknown): GuardConfig {
    this.config = sanitizeConfig(input, this.config)
    this.db.saveConfig(this.config)
    return this.config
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
    if (action === 'connect-danmu') {
      this.danmuEnabled = true
      this.pushLog('开始连接直播间弹幕')
      return { ok: true, message: 'connecting' }
    }
    if (action === 'disconnect-danmu') {
      this.danmuEnabled = false
      this.collectorStatus = 'idle'
      this.pushLog('断开直播间弹幕')
      return { ok: true, message: 'idle' }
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
      this.db.saveConfig(this.config)
      this.pushLog('已启用自动禁言')
      return { ok: true, message: 'auto ban on' }
    }
    if (action === 'disable-auto-ban') {
      this.gov = disarm(this.gov)
      this.db.saveGov(this.gov)
      this.config = sanitizeConfig({ ...this.config, auto_ban_enabled: false }, this.config)
      this.db.saveConfig(this.config)
      this.pushLog('已禁用自动禁言')
      return { ok: true, message: 'auto ban off' }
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
    if (action === 'confirm-account') {
      const ok = this.sessions.confirmPending()
      if (!ok) return { ok: false, message: 'nothing pending' }
      this.gov = { ...this.gov, selfCheckAt: 0, selfCheckOk: false }
      this.db.saveGov(this.gov)
      return { ok: true, message: 'switched' }
    }
    return { ok: false, message: 'unknown action' }
  }

  async banUser(uid: number, duration: BanDuration = { kind: 'session' }): Promise<{ ok: boolean; message: string }> {
    return this.moderate('ban', uid, duration)
  }

  async unbanUser(uid: number): Promise<{ ok: boolean; message: string }> {
    return this.moderate('unban', uid)
  }

  private async moderate(op: 'ban' | 'unban', uid: number, duration: BanDuration = { kind: 'session' }): Promise<{ ok: boolean; message: string }> {
    if (!Number.isSafeInteger(uid) || uid <= 0) return { ok: false, message: 'uid 必须是正整数。' }
    const session = this.sessions.load().execution
    const roomId = this.roomId()
    if (!session || roomId <= 0) return { ok: false, message: '没有执行账号或房间号，不能操作。' }
    const result = op === 'ban'
      ? await sendBan({
          fetchImpl: this.fetchImpl,
          roomId,
          uid,
          text: '',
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
      this.db.insertBan({
        liveKey: this.liveKeyCache.key || `room:${roomId}:manual`,
        uid,
        verdictId: null,
        status: result.kind,
        detail: result.code === null ? '' : String(result.code),
        createdAt: this.now(),
      })
    }
    const described = describeModeration(op, uid, result)
    const message = op === 'ban' ? `${described.message}，${durationLabel(duration)}` : described.message
    this.pushLog(message)
    return { ok: described.ok, message }
  }

  async roomBanPage(page: number): Promise<SilentPage> {
    return this.loadSilentPage(page, ROOM_PAGE_SIZE)
  }

  async roomBanScan(page: number, query: string): Promise<{ ok: boolean; message: string; rows: RoomBan[]; hasMore: boolean; page: number }> {
    const result = await this.loadSilentPage(page, SCAN_PAGE_SIZE)
    if (!result.ok) return { ok: false, message: result.message, rows: [], hasMore: false, page: result.page }
    return {
      ok: true,
      message: '',
      rows: result.rows.filter((row) => matchesBan(row, query)),
      hasMore: result.page < result.totalPage,
      page: result.page,
    }
  }

  private async loadSilentPage(page: number, pageSize: number): Promise<SilentPage> {
    const session = this.sessions.load().execution
    const roomId = this.roomId()
    if (!session || roomId <= 0) {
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

  async adminCommand(command: string, history: AdminTurn[]): Promise<{ reply: string }> {
    const text = command.trim().slice(0, 2000)
    if (text === '') return { reply: '请输入命令。' }
    logInfo(`info admin command chars=${text.length} history=${history.length}`)
    let raw = ''
    try {
      raw = await this.complete(adminSystem(this.config.ban_policy), adminMessages(history, text).map((item) => `${item.role}: ${item.content}`).join('\n'), 0.2)
    } catch (error) {
      const message = error instanceof Error ? error.message : '模型不可用'
      logInfo(`warn admin command failed ${message.replace(/SESSDATA|bili_jct|\btoken\b/gi, '[redacted]')}`)
      return { reply: message }
    }
    const parsed = parseAdminReply(raw)
    const notes: string[] = []
    for (const action of parsed.actions) {
      const result = action.op === 'ban' ? await this.banUser(action.uid, action.duration) : await this.unbanUser(action.uid)
      notes.push(result.message)
    }
    return { reply: notes.length === 0 ? parsed.reply : `${parsed.reply}\n${notes.join('\n')}` }
  }

  async hydrateBanNames(payload: StatsPayload): Promise<void> {
    for (const item of this.recentDanmu) {
      if (item.uname) this.nameCache.set(item.uid, { name: item.uname, at: this.now() })
    }
    const missing = [...new Set([...payload.bansSession, ...payload.bansRoom].filter((row) => row.uname === '').map((row) => row.uid))]
    await Promise.all(missing.map((uid) => this.rememberName(uid)))
    const apply = <T extends { uid: number; uname: string }>(row: T): T => {
      if (row.uname) return row
      const name = this.nameCache.get(row.uid)?.name ?? ''
      return name ? { ...row, uname: name } : row
    }
    payload.bansSession = payload.bansSession.map(apply)
    payload.bansRoom = payload.bansRoom.map(apply)
  }

  private async rememberName(uid: number): Promise<void> {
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
        danmuPerMin: this.danmuPerMin,
        sessionBanCount: this.db.countSessionBans(this.liveKeyCache.key),
        roomBanTick: this.roomBanTick,
        roomBanComplete: this.roomBanComplete,
      },
      bansSession: this.liveKeyCache.key ? this.db.listBans({ liveKey: this.liveKeyCache.key }) : [],
      bansRoom: this.db.listBans({ roomId: this.roomId() }),
      alertDanmu: this.db.listAlertDanmu(this.roomId()),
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

  liveTarget(): LiveTarget | null {
    const slot = this.sessions.load().execution
    if (!slot) return null
    const roomId = slot.roomId || this.lookedRoom
    if (roomId <= 0) return null
    return { roomId, slot: { ...slot, roomId } }
  }

  attachCollector(): () => void {
    if (this.collectorStop) return this.collectorStop
    const controller = new AbortController()
    const task = runCollector({
      signal: controller.signal,
      target: () => this.liveTarget(),
      port: () => this.port,
      post: (messages, target) => this.postBatch(messages, target),
      enabled: () => this.danmuEnabled,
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

  private startMeters(): void {
    if (this.meterTimer) return
    const tick = () => {
      void this.refreshMeters()
    }
    tick()
    this.meterTimer = setInterval(tick, 10_000)
  }

  private async refreshMeters(): Promise<void> {
    const roomId = this.roomId()
    this.danmuPerMin = this.db.countRecentRaw(roomId, this.now() - 60_000)
    const key = roomId > 0 ? await fetchLiveKey(roomId, this.fetchImpl).catch(() => '') : ''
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
      return
    }
    try {
      const listed = await client.listProviders()
      this.apiConnected = Array.isArray(listed) && listed.length > 0
    } catch {
      this.apiConnected = false
    }
  }

  close(): void {
    if (this.stopped) return
    this.stopped = true
    if (this.meterTimer) clearInterval(this.meterTimer)
    setLogSink(null)
    this.collectorStop?.()
    this.server?.close()
    this.db.close()
  }
}
