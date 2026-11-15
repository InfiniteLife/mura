import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { closeSync, cpSync, existsSync, mkdirSync, openSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const vendor = join(root, 'vendor/excalidraw')
const readJSON = path => JSON.parse(readFileSync(path, 'utf8'))
const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
export const sourceFingerprint = (...inputs) => createHash('sha256').update(JSON.stringify(inputs)).digest('hex')

export function applyPatchQueue(source, patches, threeWay = false) {
  for (const patch of patches) {
    try {
      if (!threeWay) git(source, 'apply', '--check', patch)
      git(source, 'apply', ...(threeWay ? ['--3way', '--index'] : []), patch)
    } catch (error) {
      throw new Error(`Review and rebase patch ${patch} in ${source}. No patch was skipped.\n${error.stderr || error.message}`)
    }
  }
}

function configuration() {
  const pin = readJSON(join(vendor, 'upstream.json'))
  if (!/^[a-f0-9]{40}$/.test(pin.revision)) throw new Error('Excalidraw upstream revision must be an exact 40-character commit ID')
  const patches = pin.patches.map(name => {
    if (!/^[a-z0-9-]+\.patch$/.test(name)) throw new Error('Invalid source patch filename')
    return join(vendor, 'patches', name)
  })
  const fingerprint = sourceFingerprint(pin, patches.map(path => readFileSync(path, 'utf8')),
    readFileSync(join(root, 'package-lock.json'), 'utf8'), readFileSync(fileURLToPath(import.meta.url), 'utf8'))
  const dir = join(root, '.cache/excalidraw', fingerprint)
  return { pin, patches, fingerprint, dir, source: join(dir, 'source') }
}

function sourceDigest(source) {
  if (git(source, 'ls-files', '--others', '--exclude-standard')) {
    throw new Error(`Untracked source changes in ${source}; preserve/review them before building`)
  }
  return sourceFingerprint(git(source, 'rev-parse', 'HEAD'), git(source, 'diff', '--binary', '--full-index', 'HEAD'))
}

export function getExcalidrawBuild() {
  const config = configuration()
  const marker = join(config.dir, 'ready.json')
  if (!existsSync(marker)) throw new Error('Excalidraw source build missing or stale. Run npm run setup:excalidraw first.')
  const ready = readJSON(marker)
  if (ready.fingerprint !== config.fingerprint || ready.sourceDigest !== sourceDigest(config.source)) {
    throw new Error('Excalidraw source changed after building; review it and regenerate the patch before rebuilding.')
  }
  return { ...config, dist: join(config.source, 'packages/excalidraw/dist/prod'), publicDir: join(config.dir, 'public') }
}

function checkout(source, pin, ref) {
  mkdirSync(source, { recursive: true })
  git(source, 'init', '--quiet')
  git(source, 'config', 'core.autocrlf', 'false')
  git(source, 'remote', 'add', 'origin', pin.repository)
  git(source, 'fetch', '--depth', '1', 'origin', ref)
  git(source, 'checkout', '--detach', 'FETCH_HEAD')
}

async function prepare() {
  const config = configuration(), { pin, patches, source, dir, fingerprint } = config
  if (readJSON(join(root, 'node_modules/@excalidraw/excalidraw/package.json')).version !== pin.packageVersion) {
    throw new Error(`Install @excalidraw/excalidraw@${pin.packageVersion}; published API types/runtime dependencies must match the pinned source release.`)
  }
  if (existsSync(join(dir, 'ready.json'))) { getExcalidrawBuild(); console.log(`Excalidraw source build ready: ${pin.release}`); return }
  if (!existsSync(source)) {
    checkout(source, pin, pin.revision)
    if (git(source, 'rev-parse', 'HEAD') !== pin.revision) throw new Error('Upstream checkout does not match the pinned commit')
    if (readJSON(join(source, 'packages/excalidraw/package.json')).version !== pin.packageVersion) throw new Error('Upstream package version does not match the pin')
    applyPatchQueue(source, patches)
    writeFileSync(join(dir, 'source.json'), JSON.stringify({ digest: sourceDigest(source) }))
  }
  if (!existsSync(join(dir, 'source.json')) || readJSON(join(dir, 'source.json')).digest !== sourceDigest(source)) {
    throw new Error(`Incomplete or modified checkout at ${source}. Preserve it for inspection; do not reset it blindly.`)
  }
  console.log(`Building upstream ${pin.release} (${pin.revision}) with ${patches.length} source patches`)
  // Reuse upstream's SDK bundler, not its web app/workspace install. Build tools and
  // external runtime dependencies are pinned in Mura's npm lockfile.
  const logPath = join(dir, 'build.log'), log = openSync(logPath, 'w')
  try {
    execFileSync(process.execPath, [join(source, 'scripts/buildPackage.js')], {
      cwd: join(source, 'packages/excalidraw'), stdio: ['ignore', log, log],
    })
  } catch (error) {
    throw new Error(`Upstream SDK build failed (${error.status}). Inspect ${logPath}`)
  } finally { closeSync(log) }
  console.log(`Upstream compiler output (including Sass deprecations): ${logPath}`)
  const dist = join(source, 'packages/excalidraw/dist/prod')
  if (!existsSync(join(dist, 'index.js')) || !existsSync(join(dist, 'index.css'))) throw new Error('Upstream build did not produce the expected SDK entrypoints')
  const assets = join(dir, 'public/excalidraw')
  mkdirSync(assets, { recursive: true })
  cpSync(join(dist, 'fonts'), join(assets, 'fonts'), { recursive: true })
  cpSync(join(source, 'LICENSE'), join(assets, 'LICENSE.excalidraw'))
  cpSync(join(source, 'packages/excalidraw/fonts'), join(assets, 'font-notices'), {
    recursive: true, filter: path => !/\.(?:ts|css|woff2)$/.test(path),
  })
  writeFileSync(join(dir, 'ready.json'), JSON.stringify({ fingerprint, sourceDigest: sourceDigest(source), revision: pin.revision }, null, 2))
  console.log(`Excalidraw source build ready: ${dist}`)
}

async function checkUpstream(ref) {
  if (!ref || ref.startsWith('-')) throw new Error('Supply an upstream release tag or commit: npm run excalidraw:check-upstream -- vX.Y.Z')
  const { pin, patches } = configuration()
  const source = join(root, '.cache', `excalidraw-candidate-${Date.now()}`)
  checkout(source, pin, ref)
  const revision = git(source, 'rev-parse', 'HEAD')
  const version = readJSON(join(source, 'packages/excalidraw/package.json')).version
  // Supply the old blobs needed by git's three-way merge. Conflicts remain in this
  // candidate for review; the accepted pin/build and the user's board stay untouched.
  git(source, 'fetch', '--depth', '1', 'origin', pin.revision)
  console.log(`Candidate ${revision}, package ${version}: ${source}`)
  applyPatchQueue(source, patches, true)
  console.log('Patches merged. This is an applicability check, not compatibility approval. Review the diff, update the pin and matching npm package, then rebuild and run the board checks. No accepted files were changed.')
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const action = process.argv[2] || 'prepare'
  const run = action === 'prepare' ? prepare : action === 'check-upstream' ? () => checkUpstream(process.argv[3]) : () => { throw new Error(`Unknown action: ${action}`) }
  Promise.resolve().then(run).catch(error => { console.error(error.message); process.exitCode = 1 })
}
