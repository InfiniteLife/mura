import { afterEach, expect, test } from 'vitest'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { ensureDesktopBuild } from '../scripts/desktop-build.mjs'
import { windowsLaunch } from '../scripts/windows-launch.mjs'

const roots = []
afterEach(() => { for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }) })
function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'mura-launch-')); roots.push(root)
  for (const dir of ['src', 'scripts', 'vendor', 'node_modules', 'out/main', 'out/preload', 'out/renderer']) mkdirSync(join(root, dir), { recursive: true })
  for (const file of ['package.json', 'package-lock.json', 'tsconfig.json', 'electron.vite.config.ts', 'node_modules/.package-lock.json']) writeFileSync(join(root, file), '{}')
  writeFileSync(join(root, 'src/board.ts'), 'current source')
  let builds = 0
  const build = () => {
    builds++
    for (const file of ['main/index.js', 'preload/index.cjs', 'renderer/index.html']) writeFileSync(join(root, 'out', file), `excalidraw ${builds}`)
  }
  return { root, build, builds: () => builds }
}
test('taskbar and shortcut identities relaunch Mura through its current-source launcher', () => {
  const { shortcut, appDetails } = windowsLaunch('D:\\Dev Work\\Mura', 'C:\\Windows', 'D:\\Test profile')
  expect(shortcut.appUserModelId).toBe('InfiniteLife.Mura')
  expect(shortcut.target).toBe('C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe')
  expect(shortcut.args).toContain('-File "D:\\Dev Work\\Mura\\scripts\\launch-desktop.ps1"')
  expect(shortcut.args).toContain('-UserDataDir "D:\\Test profile"')
  expect(shortcut.args).toContain('-WindowStyle Hidden')
  expect(appDetails).toEqual({ appId: shortcut.appUserModelId, appIconPath: shortcut.icon, appIconIndex: 0,
    relaunchCommand: `"${shortcut.target}" ${shortcut.args}`, relaunchDisplayName: 'Mura' })
  expect(windowsLaunch('D:\\Mura', 'C:\\Windows').shortcut.args).not.toContain('-UserDataDir')
})
test('rebuilds changed source and tampered/legacy output, but reuses an intact current build', () => {
  const f = fixture()
  expect(ensureDesktopBuild(f.root, f.build)).toBe(true)
  expect(ensureDesktopBuild(f.root, f.build)).toBe(false)
  writeFileSync(join(f.root, 'src/board.ts'), 'updated source')
  expect(ensureDesktopBuild(f.root, f.build)).toBe(true)
  writeFileSync(join(f.root, 'out/main/index.js'), 'legacy tldraw build')
  expect(ensureDesktopBuild(f.root, f.build)).toBe(true)
  expect(f.builds()).toBe(3)
  rmSync(join(f.root, 'out/renderer/index.html'))
  expect(ensureDesktopBuild(f.root, f.build)).toBe(true)
})
test('a failed rebuild never approves stale output or records success', () => {
  const f = fixture(); ensureDesktopBuild(f.root, f.build)
  writeFileSync(join(f.root, 'vendor/renderer.patch'), 'updated patch')
  expect(() => ensureDesktopBuild(f.root, () => { throw new Error('Build failed') })).toThrow('Build failed')
  expect(ensureDesktopBuild(f.root, f.build)).toBe(true)
  expect(readFileSync(join(f.root, 'out/main/index.js'), 'utf8')).toBe('excalidraw 2')
})
test('source changes during preparation are not marked current', () => {
  const f = fixture()
  expect(() => ensureDesktopBuild(f.root, () => { f.build(); writeFileSync(join(f.root, 'src/board.ts'), 'changed during build') })).toThrow(/changed during/)
})
