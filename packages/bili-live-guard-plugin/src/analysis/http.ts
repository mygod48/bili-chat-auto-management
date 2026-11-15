import type { IncomingMessage, ServerResponse } from 'node:http'
import type { GuardConfig } from '../dsh/config.ts'
import type { IncomingDanmu } from '../collector/filter.ts'
import { readIncoming } from './pipeline.ts'
import type { StatsPayload } from './stats-payload.ts'
import { statsHtml } from 'bili-live-guard-stat-fe'
import type { SyncPayload } from './sync-handler.ts'
import { authorizeHeader, parseSync } from './sync-handler.ts'
import { SESSION_SYNC_PATH } from 'bili-live-guard-typings'
import { logInfo } from '../dsh/redact.ts'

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
  adminCommand(command: string, history: Array<{ role: 'user' | 'assistant'; content: string }>): Promise<{ reply: string }>
  exportJsonl(): string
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

function headerToken(request: IncomingMessage): string | undefined {
  const header = request.headers['x-plugin-token']
  return Array.isArray(header) ? header[0] : header
}

export function handleRequest(app: HttpApp, request: IncomingMessage, response: ServerResponse): void {
  void (async () => {
    const path = request.url?.split('?')[0] ?? '/'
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
      if (request.method === 'GET' && path === '/api/v1/stats') {
        const payload = app.snapshot()
        await app.hydrateBanNames(payload)
        send(response, 200, payload)
        return
      }
      if (request.method === 'GET' && path === '/api/v1/room-bans') {
        const query = new URL(request.url ?? '/', 'http://127.0.0.1').searchParams
        const page = Number(query.get('page') ?? '1')
        const mode = query.get('scan')
        if (mode === '1') send(response, 200, await app.roomBanScan(page, query.get('q') ?? ''))
        else send(response, 200, await app.roomBanPage(page))
        return
      }
      if (request.method === 'GET' && path === '/api/v1/verdicts.jsonl') {
        send(response, 200, app.exportJsonl(), 'application/x-ndjson; charset=utf-8')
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
      if (request.method === 'POST' && path === '/api/v1/config') {
        const raw = await readBody(request)
        send(response, 200, { ok: true, config: app.updateConfig(JSON.parse(raw)) })
        return
      }
      if (request.method === 'POST' && path === '/api/v1/admin') {
        const raw = await readBody(request)
        const body = JSON.parse(raw) as { command?: unknown; history?: unknown }
        const history: Array<{ role: 'user' | 'assistant'; content: string }> = []
        if (Array.isArray(body.history)) {
          for (const item of body.history) {
            if (typeof item !== 'object' || item === null) continue
            const record = item as { role?: unknown; content?: unknown }
            if ((record.role !== 'user' && record.role !== 'assistant') || typeof record.content !== 'string') continue
            history.push({ role: record.role, content: record.content })
          }
        }
        const reply = await app.adminCommand(typeof body.command === 'string' ? body.command : '', history.slice(-6))
        send(response, 200, reply)
        return
      }
      if (request.method === 'POST' && path === '/api/v1/runtime') {
        const raw = await readBody(request)
        const action = (JSON.parse(raw) as { action?: unknown }).action
        const result = app.runtimeAction(typeof action === 'string' ? action : '')
        send(response, result.ok ? 200 : 409, result)
        return
      }
      if (request.method === 'POST' && path === '/api/v1/barrage/batch') {
        if (!authorizeHeader(headerToken(request), app.executionCsrf())) {
          send(response, 401, { ok: false, message: 'token mismatch' })
          return
        }
        const raw = await readBody(request)
        const incoming = readIncoming(JSON.parse(raw))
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
