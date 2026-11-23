// Portable data must contain the selected originals, not a handle into a running Mura project.
const assert = require('node:assert/strict')
const { createHash } = require('node:crypto')
const { mkdtemp, mkdir, readFile, rm } = require('node:fs/promises')
const { tmpdir } = require('node:os')
const { basename, dirname, join, resolve } = require('node:path')
const { _electron } = require('playwright')
const { hiddenFrameArgs, enableHiddenFrames } = require('./fixtures/hidden-frames.cjs')

async function run(rendererUrl) {
  const temp = await mkdtemp(join(tmpdir(), 'mura-original-ops-'))
  const source = join(temp, 'source'), copy = join(temp, 'copy')
  await mkdir(source); await mkdir(copy)
  const env = { ...process.env, TEMP: temp, TMP: temp }
  delete env.ELECTRON_RUN_AS_NODE; delete env.ELECTRON_RENDERER_URL
  if (rendererUrl) env.ELECTRON_RENDERER_URL = rendererUrl
  const app = await _electron.launch({ executablePath: require('electron'), env,
    args: [process.env.MURA_CHECK_APP_ROOT || join(__dirname, '..'), '--verify-board', '--user-data-dir=' + join(temp, 'profile'), ...hiddenFrameArgs] })
  try {
    const page = await app.firstWindow()
    await enableHiddenFrames(page)
    page.setDefaultTimeout(10000)
    const choose = dir => app.evaluate(({ dialog }, dir) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [dir] })
    }, dir)
    await choose(source)
    await page.waitForFunction(() => window.trial)
    const originals = await page.evaluate(async () => {
      const files = {}, scene = []
      for (let n = 0; n < 16; n++) {
        const c = document.createElement('canvas'); c.width = 31 + n; c.height = 40
        const ctx = c.getContext('2d'); ctx.fillStyle = 'rgb(' + (n * 12) + ',80,120)'; ctx.fillRect(0, 0, c.width, c.height)
        const id = 'file-' + n, mimeType = n % 2 ? 'image/jpeg' : 'image/png'
        files[id] = { id, created: 1, mimeType, dataURL: c.toDataURL(mimeType) }
        scene.push({ id: 'image-' + n, fileId: id, type: 'image', x: 50 + n * 300, y: 60, width: c.width, height: c.height,
          scale: [1, 1], status: 'saved', customData: { name: id, sourceWidth: c.width, sourceHeight: c.height } })
      }
      scene.push({ id: 'box', type: 'rectangle', x: 100, y: 300, width: 80, height: 80 })
      const elements = window.trial.restoreElements(scene, null)
      const heavy = await window.desktop.createProject({ elements, files, appState: {} })
      const small = await window.desktop.editProject(heavy.token, { type: 'create-board', name: 'Shared original', folderId: null })
      await window.desktop.saveProject(small.token, { elements: [elements[0]], files: { 'file-0': files['file-0'] }, appState: {} })
      await window.desktop.switchBoard(small.token, heavy.boardId)
      await window.desktop.setToolSettings({ showAll: false, imageGeneration: true })
      return Object.fromEntries(Object.entries(files).map(([id, f]) => [id, f.dataURL]))
    })
    await page.reload()
    await page.waitForFunction(() => Object.keys(window.trial?.api.getFiles() || {}).length === 16)
    assert.match(await page.evaluate(() => window.trial.api.getFiles()['file-0'].dataURL), /^mura-asset:\/\//)
    await page.evaluate(() => { window.sharedEditor = window.trial.api })
    for (const [name, count] of [['Shared original', 1], ['Main board', 17], ['Shared original', 1], ['Main board', 17]]) {
      await page.getByRole('tab', { name, exact: true }).click()
      await page.waitForFunction(count => window.trial?.api.getSceneElements().length === count, count)
      assert.ok(await page.evaluate(() => window.trial.api === window.sharedEditor), 'Sharing an unchanged original between large and small boards must not remount the editor')
    }
    console.log('PASS Mixed-size tabs share a verified original without tearing down the editor')
    await app.evaluate(({ clipboard, ipcMain }) => {
      clipboard.write = async ([item]) => { globalThis.multiScene = JSON.parse(await (await item.getType('web application/vnd.mura.images+json')).text()) }
      ipcMain.removeHandler('mura:start-generation')
      ipcMain.handle('mura:start-generation', (_event, _token, request) => { globalThis.sent = request.references; return { id: 'captured' } })
    })
    await page.evaluate(() => {
      Object.defineProperties(navigator.clipboard, {
        write: { configurable: true, value: async ([item]) => {
          window.copiedImage = JSON.parse(await (await item.getType('web application/vnd.mura.image+json')).text())
          const bmp = await createImageBitmap(await item.getType('image/png'))
          window.copiedSize = [bmp.width, bmp.height]; bmp.close()
        } },
        writeText: { configurable: true, value: async text => { window.copiedText = JSON.parse(text) } },
      })
    })
    async function select(...ids) {
      await page.evaluate(ids => {
        window.trial.api.updateScene({ appState: { selectedElementIds: Object.fromEntries(ids.map(id => [id, true])) }, captureUpdate: 'NEVER' })
        document.querySelector('.excalidraw').focus()
      }, ids)
      await page.waitForFunction(ids => ids.every(id => window.trial.api.getAppState().selectedElementIds[id]), ids)
    }
    await select('image-1'); await page.keyboard.press('Control+c')
    await page.waitForFunction(() => window.copiedSize)
    assert.deepEqual(await page.evaluate(() => window.copiedSize), [32, 40])
    assert.equal(await page.evaluate(() => window.copiedImage.files['file-1'].dataURL), originals['file-1'])
    await select('image-0', 'image-15'); await page.keyboard.press('Control+c')
    await page.getByRole('status', { name: '', exact: true }).filter({ hasText: 'Copied 2 separate original image files' }).first().waitFor()
    const multi = await app.evaluate(() => globalThis.multiScene)
    assert.deepEqual(Object.keys(multi.files).sort(), ['file-0', 'file-15'])
    for (const id of Object.keys(multi.files)) assert.equal(multi.files[id].dataURL, originals[id])
    console.log('PASS Selected clipboard PNG, JPEG and offscreen file carry original bytes')

    await select('image-0')
    if (!await page.getByRole('button', { name: 'Edit with AI', exact: true }).isVisible()) {
      await page.getByRole('button', { name: 'Details', exact: true }).click()
    }
    await page.getByRole('button', { name: 'Edit with AI', exact: true }).click()
    await page.getByLabel('Additional prompt', { exact: true }).fill('Keep the original colors')
    await page.getByRole('button', { name: 'Generate image', exact: true }).click()
    await app.evaluate(() => new Promise((resolve, reject) => {
      const until = Date.now() + 8000
      const tick = () => globalThis.sent ? resolve() : Date.now() >= until ? reject(new Error('No simulated submission')) : setTimeout(tick, 20)
      tick()
    }))
    const refs = await app.evaluate(() => globalThis.sent)
    assert.equal(refs.length, 1); assert.equal(refs[0].dataURL, originals['file-0'])
    console.log('PASS Explicit provider request gets only the connected original; no provider ran')

    await choose(copy)
    await page.keyboard.press('Control+Shift+s')
    await page.locator('.project-heading').getByText('copy', { exact: true }).waitFor()
    const manifest = JSON.parse(await readFile(join(copy, 'project.json'), 'utf8'))
    const board = JSON.parse(await readFile(join(copy, 'boards', manifest.boards[0].id + '.json'), 'utf8'))
    assert.equal(Object.keys(board.assets).length, 16)
    for (const [id, dataURL] of Object.entries(originals)) {
      const bytes = Buffer.from(dataURL.split(',')[1], 'base64'), asset = board.assets[id]
      assert.equal(asset.hash, createHash('sha256').update(bytes).digest('hex'))
      assert.deepEqual(await readFile(join(copy, 'assets', asset.hash + (asset.mimeType === 'image/png' ? '.png' : '.jpg'))), bytes)
    }
    assert.ok(!JSON.stringify(board).includes('mura-asset:'))
    console.log('PASS Project copy owns all 16 exact originals, including never-visible images')
    await select('image-0', 'box'); await page.keyboard.press('Control+c')
    await page.waitForFunction(() => window.copiedText)
    const mixed = await page.evaluate(() => window.copiedText)
    assert.deepEqual(Object.keys(mixed.files), ['file-0']); assert.equal(mixed.files['file-0'].dataURL, originals['file-0'])
    console.log('PASS Native mixed selection is portable outside the copied project')
  } finally {
    await app.evaluate(({ app }) => app.exit()).catch(() => {})
    await app.close().catch(() => {})
    if (dirname(resolve(temp)) !== resolve(tmpdir()) || !basename(temp).startsWith('mura-original-ops-')) throw new Error('Unexpected fixture root')
    await rm(temp, { recursive: true, force: true, maxRetries: 4, retryDelay: 150 })
  }
}
async function main() {
  if (!process.argv.includes('--dev')) return run()
  const { resolveConfig } = await import('electron-vite'), { createServer, mergeConfig } = await import('vite')
  const { config } = await resolveConfig({}, 'serve', 'development')
  const server = await createServer(mergeConfig(config.renderer, { server: { host: '127.0.0.1', port: 0, hmr: false } }))
  try { await server.listen(); await run('http://127.0.0.1:' + server.httpServer.address().port) }
  finally { await server.close() }
}
main().catch(error => { console.error(error); process.exitCode = 1 })
