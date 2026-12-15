import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { build } from 'vite'

if (process.platform !== 'win32' || process.arch !== 'x64') throw Error('Build on Windows x64 with Node x64.')
const run = (file, args, options = {}) => execFileSync(file, args, { windowsHide: true, stdio: 'inherit', ...options })
const sha = bytes => createHash('sha256').update(bytes).digest('hex')
const pkg = JSON.parse(readFileSync('package.json', 'utf8'))
const runtime = resolve('node_modules/electron/dist')
if (readFileSync(join(runtime, 'version'), 'utf8').trim() !== pkg.devDependencies.electron) {
  throw Error('Run npm run setup:electron for the pinned runtime.')
}
mkdirSync('.cache', { recursive: true })
const work = mkdtempSync(resolve('.cache/preview-'))
const stage = join(work, 'files')
const app = join(stage, 'resources/app')
const release = resolve('release')
mkdirSync(release, { recursive: true })

// Only extract pinned build tools, never a floating "latest" or an unchecked cache hit.
async function tool(tag, name, checksum) {
  const path = resolve('.cache', name)
  const download = !existsSync(path)
  const response = download && await fetch('https://github.com/electron-userland/electron-builder-binaries/releases/download/' + tag + '/' + name)
  if (response && !response.ok) throw Error(name + ': HTTP ' + response.status)
  const bytes = response ? Buffer.from(await response.arrayBuffer()) : readFileSync(path)
  if (sha(bytes) !== checksum) throw Error('Unexpected checksum for ' + path)
  if (download) writeFileSync(path, bytes, { flag: 'wx' })
  run(join(process.env.SystemRoot, 'System32/tar.exe'), ['-xf', path, '-C', work])
}
await tool('nsis@1.2.1', 'nsis-bundle-3.12.tar.gz', '56997fdefe25e7928a1a68b4583d08b240b66cf660234053b20131a74cc082f4')
await tool('win-codesign@1.1.0', 'rcedit-windows-2_0_0.zip', 'c66591ebe0919c60231f0bf79ff223e6504bfa69bc13edc1fa8bfc6177b73402')

// No checkout, node_modules, desktop scripts, profiles or user media in the application.
for (const name of readdirSync(runtime)) {
  if (name === 'resources') continue
  cpSync(join(runtime, name), join(stage, name === 'electron.exe' ? 'Mura.exe' : name), { recursive: true })
}
for (const path of ['LICENSE', 'resources/brand/mura.ico', 'scripts/mesh-preview.py',
  'examples/generation/qwen-image-21-api.json', 'examples/generation/z-image-turbo-api.json',
  'examples/generation/z-image-turbo-img2img-api.json', 'out/main/index.js', 'out/main/THIRD-PARTY.md',
  'out/preload/index.cjs', 'out/renderer']) {
  cpSync(path, join(app, path), { recursive: true })
}
cpSync('out/main/pdf-reader', join(app, 'out/pdf-reader'), { recursive: true })
writeFileSync(join(app, 'package.json'), JSON.stringify({
  name: 'mura-preview', productName: 'Mura Preview', version: pkg.version, main: pkg.main, type: 'module',
}))
await build({
  configFile: false, publicDir: false, ssr: { noExternal: true },
  define: { 'import.meta.muraProfile': JSON.stringify('Mura Preview') },
  build: {
    ssr: 'scripts/mura-mcp.mjs', outDir: join(app, 'scripts'), emptyOutDir: false,
    license: { fileName: 'THIRD-PARTY.md' }, rollupOptions: { output: { entryFileNames: 'mura-mcp.mjs' } },
  },
})
const icon = resolve('resources/brand/mura.ico')
run(join(work, 'rcedit-x64.exe'), [join(stage, 'Mura.exe'), '--set-icon', icon, '--set-version-string', 'ProductName', 'Mura Preview',
  '--set-version-string', 'FileDescription', 'Mura Preview', '--set-version-string', 'CompanyName', 'InfiniteLife',
  '--set-version-string', 'OriginalFilename', 'Mura.exe', '--set-file-version', pkg.version, '--set-product-version', pkg.version])

// Remove only the files we actually ship. Leave any user-created projects alone.
const remove = []
function manifest(folder) {
  for (const entry of readdirSync(join(stage, folder), { withFileTypes: true })) {
    const name = join(folder, entry.name)
    if (/[$"\r\n]/.test(name) || entry.isSymbolicLink()) throw Error('Unexpected package path: ' + name)
    if (entry.isDirectory()) manifest(name)
    remove.push((entry.isDirectory() ? 'RMDir' : 'Delete') + ' "$INSTDIR\\' + name + '"')
  }
}
manifest('')
writeFileSync(join(work, 'uninstall.nsh'), remove.join('\r\n'))
const name = 'Mura-' + pkg.version + '-preview-win-x64.exe'
const output = join(release, name)
const nsis = join(work, 'nsis-bundle/windows')
run(join(nsis, 'makensis.exe'), ['/V2', '/WX', '/DWORK=' + work, '/DOUTPUT=' + output,
  '/DICON=' + icon, '/DVERSION=' + pkg.version, resolve('scripts/preview.nsi')], { env: { ...process.env, NSISDIR: nsis } })
const checksum = sha(readFileSync(output)) + '  ' + name
writeFileSync(output + '.sha256', checksum + '\n')
console.log(output, checksum, 'Staging:', work)
