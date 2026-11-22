import { execFile } from 'node:child_process'
import { mkdtemp, mkdir, rm, readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { build } from 'esbuild'
import { expect, test } from 'vitest'

// A dedicated main-process-only Electron app, never the normal app or an existing profile.
test.skipIf(process.platform !== 'win32')('Windows safeStorage can reopen the synthetic credential in a fresh Electron process, then clear it', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'mura-tripo-native-'))
  const profile = join(dir, 'profile'), fixture = join(dir, 'verify.cjs')
  const key = 'synthetic-native-test-key'
  try {
    await mkdir(profile)
    await build({
      platform: 'node', format: 'cjs', bundle: true, external: ['electron'], outfile: fixture,
      stdin: { resolveDir: process.cwd(), loader: 'ts', contents: `
        import assert from 'node:assert/strict'
        import { app, BrowserWindow, safeStorage } from 'electron'
        import { TripoCredentials } from './src/main/tripo/credentials'
        const profile = process.env.MURA_FIXTURE_PROFILE
        app.disableHardwareAcceleration()
        app.setPath('userData', profile)
        app.setPath('sessionData', profile)
        app.on('browser-window-created', () => app.exit(2))
        app.whenReady().then(async () => {
          assert.equal(app.getPath('userData'), profile)
          const keys = new TripoCredentials(profile, safeStorage, {})
          if (process.env.MURA_FIXTURE_ACTION === 'save') {
            assert.equal((await keys.status()).source, 'none')
            await keys.save('synthetic-native-test-key')
            assert.equal((await keys.status()).source, 'stored')
          } else {
            assert.equal((await keys.status()).source, 'stored')
            assert.equal(await keys.get(), 'synthetic-native-test-key')
            await keys.clear()
            assert.equal((await keys.status()).source, 'none')
          }
          assert.equal(BrowserWindow.getAllWindows().length, 0)
          app.exit(0)
        }).catch(error => { console.error(error.message); app.exit(1) })
      ` },
    })
    const electron = createRequire(import.meta.url)('electron') as string
    const env = { ...process.env }
    for (const name of Object.keys(env)) if (/^(TRIPO_API_KEY|ELECTRON_RUN_AS_NODE)$/i.test(name)) delete env[name]
    const run = (action: string) => promisify(execFile)(electron, ['--user-data-dir=' + profile, '--disable-background-networking', fixture], {
      windowsHide: true, timeout: 15_000, env: { ...env, MURA_FIXTURE_PROFILE: profile, MURA_FIXTURE_ACTION: action },
    })
    await run('save')
    const file = join(profile, 'tripo-credentials', 'api-key.bin'), bytes = await readFile(file)
    expect(bytes.length).toBeGreaterThan(0)
    expect(bytes.includes(key)).toBe(false)
    await run('clear')
    await expect(readFile(file)).rejects.toMatchObject({ code: 'ENOENT' })
  } finally { await rm(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 }) }
}, 45_000)
