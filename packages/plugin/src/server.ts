import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { evaluateSync } from './sync-handler.ts'

const host = '127.0.0.1'
const ports = [7001, 7071]

function readBody(request: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    request.on('data', (chunk: Buffer) => {
      chunks.push(chunk)
      if (chunks.reduce((sum, item) => sum + item.length, 0) > 64_000) {
        reject(new Error('body too large'))
      }
    })
    request.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
    request.on('error', reject)
  })
}

function send(response: ServerResponse, status: number, body: unknown): void {
  const payload = JSON.stringify(body)
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(payload),
  })
  response.end(payload)
}

const server = createServer((request, response) => {
  void (async () => {
    if (request.method !== 'POST' || request.url?.split('?')[0] !== '/api/v1/session/sync') {
      send(response, 404, { ok: false, message: 'not found' })
      return
    }
    try {
      const raw = await readBody(request)
      const header = request.headers['x-plugin-token']
      const token = Array.isArray(header) ? header[0] : header
      const result = evaluateSync(token, raw)
      if (result.body.ok) console.log('session sync accepted')
      send(response, result.status, result.body)
    } catch {
      send(response, 400, { ok: false, message: 'invalid request' })
    }
  })()
})

function listen(port: number): Promise<void> {
  return new Promise((resolve, reject) => {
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
}

let bound: number | null = null
for (const port of ports) {
  try {
    await listen(port)
    bound = port
    break
  } catch (error) {
    const code = error instanceof Error && 'code' in error ? String(error.code) : ''
    if (code !== 'EADDRINUSE') throw error
  }
}

if (bound === null) {
  console.error('7001 and 7071 are both in use')
  process.exit(1)
}

console.log(`barrage guard listening on http://${host}:${bound}`)
