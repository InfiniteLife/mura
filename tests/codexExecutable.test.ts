import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { findCodex } from '../src/main/generation/codexExecutable'

describe.skipIf(process.platform !== 'win32')('Windows Codex discovery', () => {
  let root: string
  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'mura-codex-location-'))
    vi.stubEnv('APPDATA', join(root, 'Roaming'))
    vi.stubEnv('LOCALAPPDATA', join(root, 'Local'))
  })
  afterEach(async () => { vi.unstubAllEnvs(); await rm(root, { recursive: true, force: true }) })
  async function file(path: string) {
    await mkdir(dirname(path), { recursive: true }); await writeFile(path, 'fixture')
    return path
  }
  test('a working npm binary still wins without querying the Store', async () => {
    const triple=process.arch==='arm64'?'aarch64':'x86_64'
    const exe=await file(join(process.env.APPDATA!,'npm/node_modules/@openai/codex/node_modules/@openai','codex-win32-'+process.arch,'vendor',triple+'-pc-windows-msvc','bin/codex.exe'))
    const lookup=vi.fn()
    expect(await findCodex('',lookup)).toBe(exe)
    expect(lookup).not.toHaveBeenCalled()
  })
  test('an incomplete npm install uses the registered desktop binary, ahead of a stale standalone CLI', async () => {
    await file(join(process.env.APPDATA!, 'npm', 'codex.cmd'))
    await file(join(process.env.LOCALAPPDATA!, 'OpenAI', 'Codex', 'bin', 'codex.exe'))
    const desktop = join(root, 'Store', 'OpenAI.Codex_version')
    const exe = await file(join(desktop, 'app', 'resources', 'codex.exe'))
    expect(await findCodex('', async () => desktop)).toBe(exe)
  })
  test('a missing manual selection reports the real settings action instead of silently substituting a different executable', async () => {
    const lookup = vi.fn()
    await expect(findCodex(join(root, 'missing.exe'), lookup)).rejects.toThrow(/AI connections.*Use automatic location/)
    expect(lookup).not.toHaveBeenCalled()
    const manual = await file(join(root, 'chosen', 'codex.exe'))
    expect(await findCodex(manual, lookup)).toBe(manual)
    expect(lookup).not.toHaveBeenCalled()
  })
  test('standalone per-user installations also work without a registered desktop package', async () => {
    const standalone = await file(join(process.env.LOCALAPPDATA!, 'OpenAI', 'Codex', 'bin', 'codex.exe'))
    expect(await findCodex('', async () => undefined)).toBe(standalone)
  })
})

describe.skipIf(process.platform !== 'darwin')('Mac Codex discovery', () => {
  let root: string
  beforeEach(async () => { root = await realpath(await mkdtemp(join(tmpdir(), 'mura-codex-location-'))) })
  afterEach(async () => { await rm(root, { recursive: true, force: true }) })
  async function file(path: string) {
    const full = join(root, path)
    await mkdir(dirname(full), { recursive: true }); await writeFile(full, 'fixture')
    return full
  }
  test("npm's Node script is replaced by the program it starts, chosen by hand or found", async () => {
    const script = await file('brew/lib/node_modules/@openai/codex/bin/codex.js'), link = join(root, 'brew/bin/codex')
    await mkdir(dirname(link)); await symlink(script, link)
    const desktop = await file('Codex.app/Contents/Resources/codex')
    // An incomplete npm install must not hide a working one.
    expect(await findCodex('', undefined, [link, join(root, 'Codex.app')])).toBe(desktop)
    const triple = process.arch === 'arm64' ? 'aarch64' : 'x86_64'
    const program = await file(`brew/lib/node_modules/@openai/codex/node_modules/@openai/codex-darwin-${process.arch}/vendor/${triple}-apple-darwin/bin/codex`)
    expect(await findCodex('', undefined, [link, join(root, 'Codex.app')])).toBe(program)
    expect(await findCodex(link, undefined, [])).toBe(program)
  })
  test('the desktop app can be chosen as a whole; a missing choice points back to settings', async () => {
    const desktop = await file('Codex.app/Contents/Resources/codex')
    expect(await findCodex(join(root, 'Codex.app'), undefined, [])).toBe(desktop)
    await expect(findCodex(join(root, 'moved'), undefined, [desktop])).rejects.toThrow(/AI connections.*Use automatic location/)
  })
})
