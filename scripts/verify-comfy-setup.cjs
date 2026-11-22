const assert = require('node:assert/strict')
const { _electron } = require('playwright')
const { mkdtemp, mkdir } = require('node:fs/promises')
const { join } = require('node:path')
const { tmpdir } = require('node:os')
const repo = join(__dirname, '..'), output = join(repo, 'output/playwright/comfy-setup')
let app, page
async function run() {
  await mkdir(output, { recursive: true })
  const profile = await mkdtemp(join(tmpdir(), 'mura-setup-ui-'))
  await require('./fixtures/generation-profile.cjs')(profile)
  const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE; delete env.ELECTRON_RENDERER_URL
  app = await _electron.launch({ executablePath: require('electron'), args: [process.env.MURA_CHECK_APP_ROOT || repo, `--user-data-dir=${profile}`, '--verify-board'], env })
  page = await app.firstWindow(); page.setDefaultTimeout(5000)
  await page.waitForFunction(() => window.trial)
  const installation = (await page.evaluate(() => window.desktop.listComfyInstallations()))[0]
  assert.ok(installation, 'The UI fixture expects one already detected installation to exercise selection without installing anything')
  await app.evaluate(({ ipcMain, BrowserWindow }, installation) => {
    globalThis.testSetupInstalls = 0
    let state = { phase: 'idle', message: 'Not installed' }
    const plan = { id: 'native-fixture-plan', destination: 'D:\\Fixture\\MuraComfyUI', hardware: 'NVIDIA RTX fixture', downloadBytes: 2000000000, requiredBytes: 18000000000, availableBytes: 100000000000,
      canInstall: true, reason: '', sources: [], items: [{ name: 'ComfyUI portable', bytes: 2000000000, action: 'download' }, { name: 'Existing starter models', bytes: 12000000000, action: 'reuse', location: 'D:\\Existing models' }] }
    const replace = (name, fn) => { ipcMain.removeHandler('mura:' + name); ipcMain.handle('mura:' + name, fn) }
    replace('get-comfy-setup', () => state)
    replace('choose-comfy-setup', () => { state = { phase: 'review', message: 'Review before installing', plan }; return state })
    replace('install-comfy-setup', async (_event, id) => {
      globalThis.testSetupInstalls++
      if (id !== plan.id) throw new Error('Unexpected plan')
      state = { phase: 'downloading', message: 'Downloading verified fixture', progress: 0.4, plan }
      BrowserWindow.getAllWindows()[0].webContents.send('mura:comfy-setup', state)
      await new Promise(resolve => setTimeout(resolve, 700))
      state = { phase: 'completed', message: 'Fixture installed', plan, installation }
      return state
    })
  }, installation)
  await page.getByRole('button', { name: 'Open AI connections', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'AI connections', exact: true })
  await dialog.getByRole('button', { name: 'Install ComfyUI...', exact: true }).click()
  await dialog.getByRole('button', { name: 'Choose installation location...', exact: true }).click()
  const confirm = dialog.getByRole('button', { name: 'Download and install', exact: true })
  assert.equal(await confirm.isEnabled(), true, 'The Install button is the confirmation; no redundant checkbox should be required')
  assert.equal(await app.evaluate(() => globalThis.testSetupInstalls), 0, 'Reviewing setup must not start downloads')
  await dialog.getByText('Existing starter models', { exact: true }).waitFor()
  await page.screenshot({ path: join(output, 'review.png') })
  await confirm.click()
  await dialog.getByRole('progressbar', { name: 'ComfyUI installation progress', exact: true }).waitFor()
  await dialog.getByRole('button', { name: 'Use this installation', exact: true }).click()
  assert.equal(await dialog.getByLabel('Start automatically when Mura opens', { exact: true }).isChecked(), false)
  await dialog.getByRole('button', { name: 'Done', exact: true }).click()
  const settings = await page.evaluate(() => window.desktop.getGenerationSettings())
  assert.equal(settings.settings.comfyInstallationId, installation.id)
  assert.equal(settings.settings.comfyAutoStart, false)
  console.log('PASS Guided review shows reuse/downloads, requires confirmation, reports progress, and connects with automatic startup off')
  const closed = page.waitForEvent('close')
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close())
  await closed; await app.close(); app = null
}
run().catch(async error => { console.error(error); process.exitCode = 1; if (page) await page.screenshot({ path: join(output, 'failure.png') }).catch(() => {}) })
  .finally(async () => { if (app) await app.evaluate(({ app }) => app.exit()).catch(() => {}) })
