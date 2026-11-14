import type { IncomingMessage, ServerResponse } from 'node:http'
import type { GuardConfig } from './config.ts'
import type { IncomingDanmu } from './filter.ts'
import { readIncoming } from './pipeline.ts'
import type { StatsPayload } from './stats-page.ts'
import { statsHtml } from './stats-page.ts'
import type { SyncPayload } from './sync-handler.ts'
import { authorizeHeader, parseSync } from './sync-handler.ts'
import { logInfo } from './redact.ts'

export interface HttpApp {
  acceptSync(session: SyncPayload): void
  executionCsrf(): string
  handleBatch(messages: IncomingDanmu[]): Promise<{ status: number; body: { ok: boolean; message: string } }>
  snapshot(): StatsPayload
  updateConfig(input: unknown): GuardConfig
  runtimeAction(action: string): { ok: boolean; message: string }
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

function send(response: ServerResponse, status: number, body: unknown, type = 'application/json; charset=utf-8'): void {
  const payload = typeof body === 'string' ? body : JSON.stringify(body)
  response.writeHead(status, {
    'content-type': type,
    'content-length': Buffer.byteLength(payload),
    'cache-control': 'no-store',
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
      if (request.method === 'GET' && (path === '/' || path === '/stats')) {
        send(response, 200, statsHtml(), 'text/html; charset=utf-8')
        return
      }
      if (request.method === 'GET' && path === '/api/v1/stats') {
        send(response, 200, app.snapshot())
        return
      }
      if (request.method === 'GET' && path === '/api/v1/verdicts.jsonl') {
        send(response, 200, app.exportJsonl(), 'application/x-ndjson; charset=utf-8')
        return
      }
      if (request.method === 'POST' && path === '/api/v1/session/sync') {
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
