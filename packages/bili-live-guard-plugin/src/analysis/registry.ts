import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { biliId, parseBiliJson } from 'bili-live-guard-typings'
import { sanitizeConfig, type GuardConfig } from '../dsh/config.ts'

export interface PresetRecord {
  id: string
  name: string
  roomId: string
  anchorName: string
  config: GuardConfig
}

export interface InstanceRecord {
  id: string
  presetId: string
}

export interface RegistryFile {
  presets: PresetRecord[]
  instances: InstanceRecord[]
}

export interface InstanceView {
  id: string
  presetId: string
  presetName: string
  anchorUid: string
  anchorName: string
  roomId: string
  liveState: 'unknown' | 'on' | 'off'
  collector: string
  collectorLabel: string
  attentionId: number
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function registryPath(dataDir: string): string {
  return path.join(dataDir, 'registry.json')
}

export function instanceSqlitePath(dataDir: string, id: string): string {
  return path.join(dataDir, 'instances', `${id}.sqlite`)
}

export function isUuid(value: string): boolean {
  return UUID_RE.test(value)
}

export function emptyRegistry(): RegistryFile {
  return { presets: [], instances: [] }
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
  return value as Record<string, unknown>
}

function readPreset(value: unknown): PresetRecord | null {
  const record = asRecord(value)
  if (!record || typeof record.id !== 'string' || !isUuid(record.id)) return null
  if (typeof record.name !== 'string') return null
  const name = record.name.trim().slice(0, 40)
  if (name === '') return null
  const roomId = biliId(record.roomId)
  const anchorName = typeof record.anchorName === 'string' ? record.anchorName.slice(0, 64) : ''
  return {
    id: record.id,
    name,
    roomId,
    anchorName,
    config: sanitizeConfig(record.config),
  }
}

function readInstance(value: unknown): InstanceRecord | null {
  const record = asRecord(value)
  if (!record || typeof record.id !== 'string' || !isUuid(record.id)) return null
  if (typeof record.presetId !== 'string' || !isUuid(record.presetId)) return null
  return { id: record.id, presetId: record.presetId }
}

export function readRegistry(file: string): RegistryFile {
  try {
    const parsed = parseBiliJson(readFileSync(file, 'utf8'))
    const record = asRecord(parsed)
    if (!record) return emptyRegistry()
    const presets = Array.isArray(record.presets) ? record.presets.flatMap((item) => {
      const preset = readPreset(item)
      return preset ? [preset] : []
    }) : []
    const instances = Array.isArray(record.instances) ? record.instances.flatMap((item) => {
      const instance = readInstance(item)
      return instance ? [instance] : []
    }) : []
    return { presets, instances }
  } catch {
    return emptyRegistry()
  }
}

export function writeRegistry(file: string, data: RegistryFile): void {
  mkdirSync(path.dirname(file), { recursive: true })
  const tmp = `${file}.tmp`
  writeFileSync(tmp, JSON.stringify(data))
  renameSync(tmp, file)
}

export function removeInstanceDb(file: string): void {
  rmSync(file, { force: true })
  rmSync(`${file}-wal`, { force: true })
  rmSync(`${file}-shm`, { force: true })
}
