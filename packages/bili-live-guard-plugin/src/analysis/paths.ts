import os from 'node:os'
import path from 'node:path'

export function defaultDataDir(): string {
  return path.join(os.homedir(), '.dsh', 'storages', 'barrage_guard')
}

export function sqlitePath(dataDir: string): string {
  return path.join(dataDir, 'records.sqlite')
}

export function sessionPath(dataDir: string): string {
  return path.join(dataDir, 'session.json')
}
