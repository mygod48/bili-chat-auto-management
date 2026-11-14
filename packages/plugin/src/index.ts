import type { Context } from '@deepseek-ai/cordis'
import { Config, guardFromPlugin, type GuardConfig } from './config.ts'
import { logInfo } from './redact.ts'
import { Runtime } from './runtime.ts'

export const name = 'bili-live-guard'
export { Config }
export const inject = {}

export function apply(ctx: Context, config: GuardConfig & { open_stats?: string }): void {
  const runtime = new Runtime({
    config: guardFromPlugin(config),
    llm: () => ctx.reflect.get('llm'),
  })
  ctx.plugin({
    name: 'bili-live-guard-collector',
    apply(child) {
      child.effect(() => runtime.attachCollector())
    },
  })
  ctx.effect(async () => {
    const port = await runtime.listen()
    if (port === null) logInfo('barrage guard is not ready')
    else logInfo(`barrage guard listening on http://127.0.0.1:${port}`)
    return () => runtime.close()
  })
}

export async function startStandalone(): Promise<void> {
  const runtime = new Runtime()
  const port = await runtime.listen()
  if (port === null) {
    logInfo('7001 and 7071 are both in use')
    runtime.close()
    process.exit(1)
  }
  runtime.attachCollector()
  logInfo(`barrage guard listening on http://127.0.0.1:${port}`)
}
