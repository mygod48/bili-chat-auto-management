import { spawn } from 'node:child_process'
import { cp, mkdir, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import esbuild from 'esbuild'
import { iconPng } from './png-icon.ts'

const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const dist = path.join(packageRoot, 'dist')
const zipPath = path.join(packageRoot, 'bili-live-guard.zip')

function run(command: string, args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: 'inherit' })
    child.on('error', reject)
    child.on('exit', (code) => {
      if (code === 0) resolve()
      else reject(new Error(`${command} exited with ${String(code)}`))
    })
  })
}

await rm(dist, { recursive: true, force: true })
await rm(zipPath, { force: true })
await mkdir(dist, { recursive: true })

await esbuild.build({
  absWorkingDir: packageRoot,
  entryPoints: {
    background: 'src/background.ts',
    popup: 'src/popup.tsx',
    options: 'src/options.tsx',
  },
  bundle: true,
  format: 'esm',
  target: 'chrome127',
  outdir: dist,
  jsx: 'automatic',
  define: { 'process.env.NODE_ENV': '"production"' },
  logLevel: 'info',
})

await cp(path.join(packageRoot, 'static'), dist, { recursive: true })
await writeFile(path.join(dist, 'icon16.png'), iconPng(16))
await writeFile(path.join(dist, 'icon48.png'), iconPng(48))
await writeFile(path.join(dist, 'icon128.png'), iconPng(128))
await run('tar', ['-a', '-c', '-f', zipPath, '-C', dist, '.'])
console.log(`extension ready: ${zipPath}`)
