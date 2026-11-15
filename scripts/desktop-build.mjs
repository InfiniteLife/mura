import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'

function digest(root, paths) {
  const hash = createHash('sha256')
  function add(relative) {
    const path = join(root, relative)
    if (!existsSync(path)) { hash.update(`missing:${relative}\0`); return }
    if (statSync(path).isDirectory()) {
      for (const name of readdirSync(path).sort()) add(join(relative, name))
    } else { hash.update(relative + '\0'); hash.update(readFileSync(path)); hash.update('\0') }
  }
  for (const path of paths) add(path)
  return hash.digest('hex')
}
const inputs = ['src', 'scripts', 'vendor', 'resources', 'public', 'package.json', 'package-lock.json', 'tsconfig.json', 'electron.vite.config.ts', 'node_modules/.package-lock.json']
export function ensureDesktopBuild(root, build = () => {
  for (const command of ['npm ls --depth=0', 'npm run setup:excalidraw', 'npm run build']) {
    const child = spawnSync('cmd.exe', ['/d', '/s', '/c', command], { cwd: root, stdio: 'inherit', windowsHide: true })
    if (child.error) throw child.error
    if (child.status !== 0) throw new Error(`${command} failed. See this log; if dependencies changed, run npm ci and npm run setup:electron in the Mura folder.`)
  }
}) {
  const input = digest(root, inputs), marker = join(root, '.cache/desktop-build.json')
  let previous
  try { previous = JSON.parse(readFileSync(marker, 'utf8')) } catch { /* A missing or unreadable stamp requires a fresh build. */ }
  const complete = () => ['main/index.js', 'preload/index.cjs', 'renderer/index.html'].every(file => existsSync(join(root, 'out', file)))
  if (previous?.input === input && complete() && previous.output === digest(root, ['out'])) return false
  console.log('Preparing the current Mura app...')
  build()
  if (!complete()) throw new Error('Build did not produce the complete Mura app.')
  if (digest(root, inputs) !== input) throw new Error('Mura source changed during the build. Launch again after editing has finished.')
  mkdirSync(join(root, '.cache'), { recursive: true })
  writeFileSync(marker, JSON.stringify({ input, output: digest(root, ['out']) }))
  return true
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const rebuilt = ensureDesktopBuild(resolve(fileURLToPath(new URL('..', import.meta.url))))
    console.log(rebuilt ? 'Current build is ready.' : 'Current build is unchanged; starting immediately.')
  } catch (error) { console.error(error); process.exitCode = 1 }
}
