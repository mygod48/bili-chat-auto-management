import { readdir, stat } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const packagesDir = path.join(root, 'packages')

async function listFiles(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true })
  const files: string[] = []
  for (const entry of entries) {
    if (entry.name === 'node_modules' || entry.name === 'dist') continue
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) files.push(...(await listFiles(full)))
    else files.push(full)
  }
  return files
}

const packageNames = await readdir(packagesDir)
const missing: string[] = []
const orphans: string[] = []

for (const name of packageNames) {
  const packageRoot = path.join(packagesDir, name)
  if (!(await stat(packageRoot)).isDirectory()) continue
  const sourceDir = path.join(packageRoot, 'src')
  let sources: string[] = []
  try {
    sources = (await listFiles(sourceDir)).filter((file) => file.endsWith('.ts') || file.endsWith('.tsx'))
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
  }
  for (const source of sources) {
    const relative = path.relative(sourceDir, source).replace(/\.tsx?$/, '.md')
    const doc = path.join(packageRoot, 'markdown', relative)
    try {
      await stat(doc)
    } catch {
      missing.push(path.relative(root, doc))
    }
  }
  const markdownDir = path.join(packageRoot, 'markdown')
  let docs: string[] = []
  try {
    docs = (await listFiles(markdownDir)).filter((file) => file.endsWith('.md'))
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
  }
  for (const doc of docs) {
    const relative = path.relative(markdownDir, doc).replace(/\.md$/, '')
    const candidates = [path.join(sourceDir, `${relative}.ts`), path.join(sourceDir, `${relative}.tsx`)]
    const found = await Promise.all(
      candidates.map(async (candidate) => {
        try {
          await stat(candidate)
          return true
        } catch {
          return false
        }
      }),
    )
    if (!found.some(Boolean)) orphans.push(path.relative(root, doc))
  }
}

if (missing.length > 0 || orphans.length > 0) {
  console.error(JSON.stringify({ missing, orphans }, null, 2))
  process.exit(1)
}
