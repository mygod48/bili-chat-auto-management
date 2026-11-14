import { createServer, type Server } from 'node:http'
import { sanitizeConfig, type GuardConfig } from './config.ts'
import { BarrageDb } from './db.ts'
import { freshFilter, handleBatch } from './pipeline.ts'
import { runCollector, type LiveTarget } from './collector.ts'
import { emptyGov, effectiveBanEnabled, minuteOf, quotaRemaining, arm, disarm, resetCircuit, type GovSnapshot } from './governance.ts'
import { completeWithLlm } from './llm.ts'
import { defaultDataDir, sessionPath, sqlitePath } from './paths.ts'
import { fetchLiveKey, roomIdByUid } from './room-resolve.ts'
import { logInfo } from './redact.ts'
import { SessionStore } from './session-store.ts'
import type { StatsPayload } from './stats-page.ts'
import type { SyncPayload } from './sync-handler.ts'
import type { IncomingDanmu } from './filter.ts'
import type { FilterState } from './filter.ts'
import { SerialGate } from './queue.ts'
import { handleRequest } from './http.ts'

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
  conflict: { extensionRoom: number; lookedUp: number } | null = null
  lookedRoom = 0
  private parseStreak = 0
  private liveKeyCache = { key: '', at: 0, roomId: 0 }
  private server: Server | null = null
  private collectorStop: (() => void) | null = null
  private stopped = false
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

  runtimeAction(action: string): { ok: boolean; message: string } {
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
        rawCount: counts.raw,
        verdictCount: counts.verdicts,
        suppressedCount: counts.suppressed,
        sentCount: counts.sent,
        quotaRemaining: quotaRemaining(this.gov, this.config.ban_rate_limit_per_min, minute),
        quotaLimit: this.config.ban_rate_limit_per_min,
        roomConflict: this.conflict,
      },
      config: this.config,
      alerts: this.db.listAlerts(),
      removedHighUsers: this.db.removedHighUsers(),
      ratioUsers: this.db.ratioUsers(),
      verdicts: this.db.recentVerdicts(),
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
      onStatus: (status) => {
        this.collectorStatus = status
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

  async listen(ports = [7001, 7071]): Promise<number | null> {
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

  close(): void {
    if (this.stopped) return
    this.stopped = true
    this.collectorStop?.()
    this.server?.close()
    this.db.close()
  }
}
