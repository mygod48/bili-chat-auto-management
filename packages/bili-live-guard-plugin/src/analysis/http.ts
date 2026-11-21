import type { IncomingMessage, ServerResponse } from 'node:http'
import type { GuardConfig } from '../dsh/config.ts'
import type { InstanceView, PresetRecord } from './registry.ts'
import type { IncomingDanmu } from '../collector/filter.ts'
import { readIncoming } from './pipeline.ts'
import type { StatsPayload } from './stats-payload.ts'
import { statsHtml } from 'bili-live-guard-stat-fe'
import type { SyncPayload } from './sync-handler.ts'
import { authorizeHeader, parseSync } from './sync-handler.ts'
import { biliId, isPositiveId, parseBiliJson, SESSION_SYNC_PATH } from 'bili-live-guard-typings'
import { logInfo } from '../dsh/redact.ts'
import { durationFromHours, type BanDuration } from './ban.ts'

export interface HttpApp {
  acceptSync(session: SyncPayload): void
  executionCsrf(): string
  handleBatch(messages: IncomingDanmu[]): Promise<{ status: number; body: { ok: boolean; message: string } }>
  snapshot(): StatsPayload
  hydrateBanNames(payload: StatsPayload): Promise<void>
  roomBanPage(page: number): Promise<{ ok: boolean; message: string; rows: unknown[]; total: number; totalPage: number; page: number }>
  roomBanScan(page: number, query: string): Promise<{ ok: boolean; message: string; rows: unknown[]; hasMore: boolean; page: number }>
  updateConfig(input: unknown): GuardConfig
  runtimeAction(action: string): { ok: boolean; message: string }
  handleAlerts(msgIds: string[], op: 'ban' | 'ignore', duration?: BanDuration, draft?: boolean): Promise<{ ok: boolean; message: string; draft: string; appliedIds: string[] }>
  banDanmu(uid: string, uname: string, text: string, duration?: BanDuration): Promise<{ ok: boolean; message: string; draft: string }>
  releaseBan(uid: string, text: string): Promise<{ ok: boolean; message: string; draft: string }>
  draftPolicy(section: 'BANNED' | 'IGNORE', text: string): Promise<{ ok: boolean; draft: string }>
  saveAlertPolicy(msgIds: string[], section: 'BANNED' | 'IGNORE', line: string): Promise<{ ok: boolean; message: string }>
  previewBanPolicy(policy: string, instruction: string, profile: string, mode?: 'instruction' | 'profile'): Promise<{ ok: boolean; message: string; policy: string }>
  adminCommand(command: string, history: Array<{ role: 'user' | 'assistant'; content: string }>): Promise<{ reply: string }>
  spotCheck(count: number): Promise<{
    ok: boolean
    message: string
    rows: unknown[]
    usage: unknown
    costCny: number | null
    peak: boolean
    sampled: number
  }>
  exportJsonl(): string
  resolve(id: string): HttpApp | null
  listPresets(): PresetRecord[]
  savePreset(input: unknown): Promise<{ ok: boolean; message: string; preset?: PresetRecord }>
  deletePreset(id: string): { ok: boolean; message: string }
  listInstances(): InstanceView[]
  createInstance(presetId: string): { ok: boolean; message: string; instance?: InstanceView }
  deleteInstance(id: string): { ok: boolean; message: string }
}

function readBody(request: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    request.on('data', (chunk: Buffer) => {
      chunks.push(chunk)
      if (chunks.reduce((sum, item) => sum + item.length, 0) > 256_000) reject(new Error('body too large'))
    })
    request.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
    request.on('error', reject)
  })
}

const cors = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET, POST, OPTIONS',
  'access-control-allow-headers': 'content-type, x-plugin-token',
}

function send(response: ServerResponse, status: number, body: unknown, type = 'application/json; charset=utf-8'): void {
  const payload = typeof body === 'string' ? body : JSON.stringify(body)
  response.writeHead(status, {
    'content-type': type,
    'content-length': Buffer.byteLength(payload),
    'cache-control': 'no-store',
    ...cors,
  })
  response.end(payload)
}

function requestUrl(request: IncomingMessage): URL {
  return new URL(request.url ?? '/', 'http://127.0.0.1')
}

function instanceId(value: unknown): string {
  if (typeof value !== 'object' || value === null) return ''
  const id = (value as { instance?: unknown }).instance
  return typeof id === 'string' ? id : ''
}

function messageIds(value: { msgId?: unknown; msgIds?: unknown }): string[] {
  const many = Array.isArray(value.msgIds) ? value.msgIds.filter((id): id is string => typeof id === 'string' && id !== '') : []
  if (many.length > 0) return many.slice(0, 40)
  return typeof value.msgId === 'string' && value.msgId !== '' ? [value.msgId] : []
}

function roomApp(app: HttpApp, id: string): HttpApp | null {
  if (id === '') return app
  return app.resolve(id)
}

function headerToken(request: IncomingMessage): string | undefined {
  const header = request.headers['x-plugin-token']
  return Array.isArray(header) ? header[0] : header
}

export function handleRequest(app: HttpApp, request: IncomingMessage, response: ServerResponse): void {
  void (async () => {
    const url = requestUrl(request)
    const path = url.pathname
    try {
      if (request.method === 'OPTIONS') {
        response.writeHead(204, cors)
        response.end()
        return
      }
      if (request.method === 'GET' && (path === '/' || path === '/stats')) {
        send(response, 200, statsHtml(), 'text/html; charset=utf-8')
        return
      }
      if (request.method === 'GET' && path === '/api/v1/presets') {
        send(response, 200, { ok: true, presets: app.listPresets() })
        return
      }
      if (request.method === 'GET' && path === '/api/v1/instances') {
        send(response, 200, { ok: true, instances: app.listInstances() })
        return
      }
      if (request.method === 'GET' && path === '/api/v1/stats') {
        const target = roomApp(app, url.searchParams.get('instance') ?? '')
        if (!target) {
          send(response, 404, { ok: false, message: 'unknown instance' })
          return
        }
        const payload = target.snapshot()
        await target.hydrateBanNames(payload)
        send(response, 200, payload)
        return
      }
      if (request.method === 'GET' && path === '/api/v1/room-bans') {
        const target = roomApp(app, url.searchParams.get('instance') ?? '')
        if (!target) {
          send(response, 404, { ok: false, message: 'unknown instance' })
          return
        }
        const page = Number(url.searchParams.get('page') ?? '1')
        const mode = url.searchParams.get('scan')
        if (mode === '1') send(response, 200, await target.roomBanScan(page, url.searchParams.get('q') ?? ''))
        else send(response, 200, await target.roomBanPage(page))
        return
      }
      if (request.method === 'GET' && path === '/api/v1/verdicts.jsonl') {
        const target = roomApp(app, url.searchParams.get('instance') ?? '')
        if (!target) {
          send(response, 404, { ok: false, message: 'unknown instance' })
          return
        }
        send(response, 200, target.exportJsonl(), 'application/x-ndjson; charset=utf-8')
        return
      }
      if (request.method === 'POST' && path === SESSION_SYNC_PATH) {
        const raw = await readBody(request)
        const parsed = parseSync(headerToken(request), raw)
        if (parsed.session) {
          app.acceptSync(parsed.session)
          logInfo('session sync accepted')
        }
        send(response, parsed.status, parsed.body)
        return
      }
      if (request.method === 'POST' && path === '/api/v1/presets') {
        const raw = await readBody(request)
        const result = await app.savePreset(parseBiliJson(raw))
        send(response, result.ok ? 200 : 400, result)
        return
      }
      if (request.method === 'POST' && path === '/api/v1/presets/delete') {
        const raw = await readBody(request)
        const id = (parseBiliJson(raw) as { id?: unknown }).id
        const result = app.deletePreset(typeof id === 'string' ? id : '')
        send(response, result.ok ? 200 : 409, result)
        return
      }
      if (request.method === 'POST' && path === '/api/v1/instances') {
        const raw = await readBody(request)
        const presetId = (parseBiliJson(raw) as { presetId?: unknown }).presetId
        const result = app.createInstance(typeof presetId === 'string' ? presetId : '')
        send(response, result.ok ? 200 : 400, result)
        return
      }
      if (request.method === 'POST' && path === '/api/v1/instances/delete') {
        const raw = await readBody(request)
        const id = (parseBiliJson(raw) as { id?: unknown }).id
        const result = app.deleteInstance(typeof id === 'string' ? id : '')
        send(response, result.ok ? 200 : 409, result)
        return
      }
      if (request.method === 'POST' && path === '/api/v1/config') {
        const raw = await readBody(request)
        const body = parseBiliJson(raw) as unknown
        const target = roomApp(app, instanceId(body))
        if (!target) {
          send(response, 404, { ok: false, message: 'unknown instance' })
          return
        }
        send(response, 200, { ok: true, config: target.updateConfig(body) })
        return
      }
      if (request.method === 'POST' && path === '/api/v1/admin') {
        const raw = await readBody(request)
        const body = parseBiliJson(raw) as { command?: unknown; history?: unknown; instance?: unknown }
        const target = roomApp(app, instanceId(body))
        if (!target) {
          send(response, 404, { ok: false, message: 'unknown instance' })
          return
        }
        const history: Array<{ role: 'user' | 'assistant'; content: string }> = []
        if (Array.isArray(body.history)) {
          for (const item of body.history) {
            if (typeof item !== 'object' || item === null) continue
            const record = item as { role?: unknown; content?: unknown }
            if ((record.role !== 'user' && record.role !== 'assistant') || typeof record.content !== 'string') continue
            history.push({ role: record.role, content: record.content })
          }
        }
        const reply = await target.adminCommand(typeof body.command === 'string' ? body.command : '', history.slice(-6))
        send(response, 200, reply)
        return
      }
      if (request.method === 'POST' && path === '/api/v1/spot-check') {
        const raw = await readBody(request)
        const body = parseBiliJson(raw) as { instance?: unknown; count?: unknown }
        const target = roomApp(app, instanceId(body))
        if (!target) {
          send(response, 404, { ok: false, message: 'unknown instance', rows: [], usage: null, costCny: null, peak: false, sampled: 0 })
          return
        }
        const count = body.count
        if (typeof count !== 'number' || !Number.isInteger(count) || count < 1 || count > 100) {
          send(response, 400, { ok: false, message: '请填写 1 到 100 的整数', rows: [], usage: null, costCny: null, peak: false, sampled: 0 })
          return
        }
        send(response, 200, await target.spotCheck(count))
        return
      }
      if (request.method === 'POST' && path === '/api/v1/runtime') {
        const raw = await readBody(request)
        const body = parseBiliJson(raw) as { action?: unknown; instance?: unknown }
        const target = roomApp(app, instanceId(body))
        if (!target) {
          send(response, 404, { ok: false, message: 'unknown instance' })
          return
        }
        const result = target.runtimeAction(typeof body.action === 'string' ? body.action : '')
        send(response, result.ok ? 200 : 409, result)
        return
      }
      if (request.method === 'POST' && path === '/api/v1/alerts/act') {
        const raw = await readBody(request)
        const body = parseBiliJson(raw) as { instance?: unknown; msgId?: unknown; msgIds?: unknown; op?: unknown; hours?: unknown; draft?: unknown }
        const target = roomApp(app, instanceId(body))
        if (!target) {
          send(response, 404, { ok: false, message: 'unknown instance', draft: '', appliedIds: [] })
          return
        }
        const op = body.op === 'ignore' ? 'ignore' : body.op === 'ban' ? 'ban' : ''
        if (op === '') {
          send(response, 400, { ok: false, message: 'unknown op', draft: '', appliedIds: [] })
          return
        }
        const result = await target.handleAlerts(messageIds(body), op, durationFromHours(body.hours), body.draft !== false)
        send(response, result.ok ? 200 : 409, result)
        return
      }
      if (request.method === 'POST' && path === '/api/v1/bans/ban') {
        const raw = await readBody(request)
        const body = parseBiliJson(raw) as { instance?: unknown; uid?: unknown; uname?: unknown; text?: unknown; hours?: unknown }
        const target = roomApp(app, instanceId(body))
        if (!target) {
          send(response, 404, { ok: false, message: 'unknown instance', draft: '' })
          return
        }
        const uid = biliId(body.uid)
        if (!isPositiveId(uid)) {
          send(response, 400, { ok: false, message: 'uid 必须是正整数。', draft: '' })
          return
        }
        const result = await target.banDanmu(
          uid,
          typeof body.uname === 'string' ? body.uname : '',
          typeof body.text === 'string' ? body.text : '',
          durationFromHours(body.hours),
        )
        send(response, result.ok ? 200 : 409, result)
        return
      }
      if (request.method === 'POST' && path === '/api/v1/bans/unban') {
        const raw = await readBody(request)
        const body = parseBiliJson(raw) as { instance?: unknown; uid?: unknown; text?: unknown }
        const target = roomApp(app, instanceId(body))
        if (!target) {
          send(response, 404, { ok: false, message: 'unknown instance', draft: '' })
          return
        }
        const uid = typeof body.uid === 'string' ? body.uid : ''
        const text = typeof body.text === 'string' ? body.text : ''
        const result = await target.releaseBan(uid, text)
        send(response, result.ok ? 200 : 409, result)
        return
      }
      if (request.method === 'POST' && path === '/api/v1/alerts/draft') {
        const raw = await readBody(request)
        const body = parseBiliJson(raw) as { instance?: unknown; section?: unknown; text?: unknown }
        const target = roomApp(app, instanceId(body))
        if (!target) {
          send(response, 404, { ok: false, draft: '' })
          return
        }
        const section = body.section === 'IGNORE' ? 'IGNORE' : body.section === 'BANNED' ? 'BANNED' : ''
        if (section === '') {
          send(response, 400, { ok: false, draft: '' })
          return
        }
        const result = await target.draftPolicy(section, typeof body.text === 'string' ? body.text : '')
        send(response, 200, result)
        return
      }
      if (request.method === 'POST' && path === '/api/v1/policy/preview') {
        const raw = await readBody(request)
        const body = parseBiliJson(raw) as { policy?: unknown; instruction?: unknown; profile?: unknown; mode?: unknown }
        const result = await app.previewBanPolicy(
          typeof body.policy === 'string' ? body.policy : '',
          typeof body.instruction === 'string' ? body.instruction : '',
          typeof body.profile === 'string' ? body.profile : '',
          body.mode === 'profile' ? 'profile' : 'instruction',
        )
        send(response, result.ok ? 200 : 409, result)
        return
      }
      if (request.method === 'POST' && path === '/api/v1/alerts/policy') {
        const raw = await readBody(request)
        const body = parseBiliJson(raw) as { instance?: unknown; msgId?: unknown; msgIds?: unknown; section?: unknown; line?: unknown }
        const target = roomApp(app, instanceId(body))
        if (!target) {
          send(response, 404, { ok: false, message: 'unknown instance' })
          return
        }
        const section = body.section === 'IGNORE' ? 'IGNORE' : body.section === 'BANNED' ? 'BANNED' : ''
        if (section === '') {
          send(response, 400, { ok: false, message: 'unknown section' })
          return
        }
        const result = await target.saveAlertPolicy(messageIds(body), section, typeof body.line === 'string' ? body.line : '')
        send(response, result.ok ? 200 : 409, result)
        return
      }
      if (request.method === 'POST' && path === '/api/v1/barrage/batch') {
        if (!authorizeHeader(headerToken(request), app.executionCsrf())) {
          send(response, 401, { ok: false, message: 'token mismatch' })
          return
        }
        const raw = await readBody(request)
        const incoming = readIncoming(parseBiliJson(raw))
        if (!incoming.ok) {
          send(response, 400, { ok: false, message: incoming.message })
          return
        }
        const result = await app.handleBatch(incoming.messages)
        send(response, result.status, result.body)
        return
      }
      send(response, 404, { ok: false, message: 'not found' })
    } catch {
      if (!response.headersSent) send(response, 400, { ok: false, message: 'invalid request' })
    }
  })()
}
