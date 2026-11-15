import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'vite'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
await build({ root, configFile: path.join(root, 'vite.config.ts') })

const dist = path.join(root, 'dist')
let html = readFileSync(path.join(dist, 'index.html'), 'utf8')
html = html.replace(/<link rel="modulepreload"[^>]*>/g, '')

html = html.replace(/<link rel="stylesheet"[^>]*href="([^"]+)"[^>]*>/g, (_match, href) => {
  const css = readFileSync(path.join(dist, href.replace(/^\.\//, '')), 'utf8')
  return `<style>${css.replace(/<\/style/gi, '<\\/style')}</style>`
})

html = html.replace(/<script type="module"[^>]*src="([^"]+)"[^>]*><\/script>/g, (_match, src) => {
  const code = readFileSync(path.join(dist, src.replace(/^\.\//, '')), 'utf8')
  return `<script type="module">${code.replace(/<\/script/gi, '<\\/script')}</script>`
})

writeFileSync(path.join(dist, 'page.html'), html)
writeFileSync(
  path.join(dist, 'stats-page.js'),
  `export function statsHtml() {\n  return ${JSON.stringify(html)}\n}\n`,
)
writeFileSync(path.join(dist, 'stats-page.d.ts'), 'export function statsHtml(): string\n')
