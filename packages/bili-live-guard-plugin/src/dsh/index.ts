import type { Context } from '@deepseek-ai/cordis'
import { Config, guardFromPlugin } from './config.ts'
import { logInfo } from './redact.ts'
import { Runtime } from './runtime.ts'
import { registerGuardTools } from './tools.ts'

export const name = 'bili-live-guard'
export { Config }
export const inject = {}

export function apply(ctx: Context, config: unknown): void {
  const settingsHost = ctx as Context & {
    fiber: object
    inject(
      names: readonly string[],
      callback: (child: {
        effect(dispose: () => (() => void) | void): void
        settings: { configure(presentation: { auto?: boolean }, owner: object): () => void }
      }) => void,
    ): void
  }
  settingsHost.inject(['settings'], (child) => {
    child.effect(() => child.settings.configure({ auto: false }, settingsHost.fiber))
  })
  const runtime = new Runtime({
    config: guardFromPlugin(config),
    llm: () => ctx.reflect.get('llm'),
  })
  const events = ctx as { on: (name: string, listener: () => void) => void }
  events.on('loader/volatile-update', () => {
    runtime.replaceConfig(guardFromPlugin(config))
  })
  ctx.plugin({
    name: 'bili-live-guard-collector',
    apply(child) {
      child.effect(() => runtime.attachCollector())
    },
  })
  settingsHost.inject(['tools'], (child) => {
    const registered = registerGuardTools(child, runtime)
    logInfo(`registered ban tools ${registered}`)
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
