import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { sha, stageApp } from './package-app.mjs'

if (process.platform !== 'darwin' || process.arch !== 'arm64') throw Error('Build on a Mac with Apple silicon and Node arm64.')
const run = (file, args, options = {}) => execFileSync(file, args, { stdio: 'inherit', ...options })
const pkg = JSON.parse(readFileSync('package.json', 'utf8'))
const runtime = resolve('node_modules/electron/dist')
if (readFileSync(join(runtime, 'version'), 'utf8').trim() !== pkg.devDependencies.electron) {
  throw Error('Run npm run setup:electron for the pinned runtime.')
}
mkdirSync('.cache', { recursive: true })
const work = mkdtempSync(resolve('.cache/preview-'))
const release = resolve('release')
mkdirSync(release, { recursive: true })

const name = 'Mura Preview', id = 'io.github.infinitelife.mura.preview'
const bundle = join(work, name + '.app'), contents = join(bundle, 'Contents'), resources = join(contents, 'Resources')
// ditto keeps the links inside Electron's frameworks.
run('ditto', ['--noextattr', '--noqtn', join(runtime, 'Electron.app'), bundle])

function plist(path, change) {
  const data = JSON.parse(execFileSync('plutil', ['-convert', 'json', '-o', '-', path], { encoding: 'utf8' }))
  if (!data.CFBundleIdentifier.startsWith('com.github.Electron')) throw Error('Unexpected Electron bundle: ' + path)
  Object.assign(data, { CFBundleIdentifier: data.CFBundleIdentifier.replace('com.github.Electron', id),
    CFBundleShortVersionString: pkg.version, CFBundleVersion: pkg.version })
  change(data)
  execFileSync('plutil', ['-convert', 'xml1', '-o', path, '-'], { input: JSON.stringify(data) })
  return data
}

// Electron finds its helper apps by the name of the main one.
const frameworks = join(contents, 'Frameworks')
for (const folder of readdirSync(frameworks).filter(entry => /^Electron Helper.*\.app$/.test(entry))) {
  const from = folder.slice(0, -4), to = from.replace('Electron', name), helper = join(frameworks, to + '.app')
  renameSync(join(frameworks, folder), helper)
  renameSync(join(helper, 'Contents/MacOS', from), join(helper, 'Contents/MacOS', to))
  plist(join(helper, 'Contents/Info.plist'), data => Object.assign(data, { CFBundleExecutable: to, CFBundleName: to, CFBundleDisplayName: to }))
}
renameSync(join(contents, 'MacOS/Electron'), join(contents, 'MacOS', name))
const reason = 'Mura opens the projects, pictures and models you choose.'
const info = plist(join(contents, 'Info.plist'), data => {
  // Mura turns down camera, microphone and Bluetooth requests, so it should not explain any.
  for (const key of Object.keys(data)) if (key.endsWith('UsageDescription') || key === 'ElectronAsarIntegrity') delete data[key]
  Object.assign(data, {
    CFBundleExecutable: name, CFBundleName: name, CFBundleDisplayName: name, CFBundleIconFile: 'Mura', CFBundleIconName: 'Mura',
    LSApplicationCategoryType: 'public.app-category.graphics-design', NSHumanReadableCopyright: 'Copyright 2026 InfiniteLife',
    NSDesktopFolderUsageDescription: reason, NSDocumentsFolderUsageDescription: reason, NSDownloadsFolderUsageDescription: reason,
    NSRemovableVolumesUsageDescription: reason, NSNetworkVolumesUsageDescription: reason,
  })
})

rmSync(join(resources, 'default_app.asar'))
rmSync(join(resources, 'electron.icns'))
// One picture becomes the layered icon for macOS 26 and the plain one for older systems.
run('xcrun', ['actool', resolve('resources/brand/Mura.icon'), '--compile', resources, '--app-icon', 'Mura', '--platform', 'macosx',
  '--target-device', 'mac', '--minimum-deployment-target', info.LSMinimumSystemVersion, '--output-partial-info-plist', join(work, 'icon.plist'),
  '--output-format', 'human-readable-text', '--errors', '--warnings'])
for (const file of ['Mura.icns', 'Assets.car']) if (!existsSync(join(resources, file))) throw Error('The icon was not built: ' + file)
cpSync(join(runtime, 'LICENSE'), join(resources, 'LICENSE.electron.txt'))
cpSync(join(runtime, 'LICENSES.chromium.html'), join(resources, 'LICENSES.chromium.html'))
await stageApp(join(resources, 'app'), pkg)

// Apple silicon only starts signed apps. This free signature names no publisher, so macOS still asks on the first start.
run('codesign', ['--force', '--deep', '--sign', '-', bundle])
run('codesign', ['--verify', '--deep', '--strict', bundle])

const tools = resolve('.cache/dmgbuild-2.0.0')
if (!existsSync(join(tools, 'bin/dmgbuild'))) {
  run('python3', ['-m', 'venv', tools])
  run(join(tools, 'bin/pip'), ['install', '--quiet', '--disable-pip-version-check', '--no-deps', '--require-hashes', '-r', 'scripts/disk-image.txt'])
}
const file = `Mura-${pkg.version}-preview-mac-arm64.dmg`, output = join(release, file)
rmSync(output, { force: true })
run(join(tools, 'bin/dmgbuild'), ['-s', 'scripts/disk-image.py', '-D', 'app=' + bundle, name, output])
const checksum = sha(readFileSync(output)) + '  ' + file
writeFileSync(output + '.sha256', checksum + '\n')
console.log(output, checksum, 'Staging:', work)
