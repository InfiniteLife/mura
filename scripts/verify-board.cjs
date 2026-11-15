// Built-app check with temporary profiles and generated fixtures. Replaces clipboard.
const assert = require('node:assert/strict')
const { _electron } = require('playwright')
const { mkdtemp, mkdir, writeFile, readdir, readFile } = require('node:fs/promises')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const { verifyNavigation } = require('../experiments/excalidraw/verify-navigation.cjs')
const { verifyRenderer } = require('../experiments/excalidraw/verify-renderer.cjs')
const pin = require('../vendor/excalidraw/upstream.json')
const output = join(__dirname, '../output/playwright/main-board')
const report = { date: new Date().toISOString(), checks: [], errors: [], remoteRequests: [] }
let app, page
const passed = (name, evidence) => { report.checks.push({ name, evidence }); console.log(`PASS ${name}`) }
const state = () => page.evaluate(() => window.trial.read())
const count = n => page.waitForFunction(n => window.trial.api.getSceneElements().length === n, n)
async function launch(profile) {
  const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE; delete env.ELECTRON_RENDERER_URL
  app = await _electron.launch({ executablePath: require('electron'), args: [join(__dirname, '..'), `--user-data-dir=${profile}`, '--verify-board'], env })
  page = await app.firstWindow(); page.setDefaultTimeout(10000)
  page.on('pageerror', error => report.errors.push(error.message))
  page.on('console', message => { if (message.type() === 'error') report.errors.push(message.text()) })
  page.on('request', request => { if (/^https?:/.test(request.url())) report.remoteRequests.push(request.url()) })
  await page.waitForFunction(() => window.trial)
  assert.equal(await page.evaluate(() => window.trial.revision), pin.revision)
  assert.ok(page.url().startsWith('file:///'))
}
async function drop() {
  return page.evaluate(async () => {
    const transfer = new DataTransfer(), sources = []
    for (const [width, height] of [[3840, 2160], [6000, 4000]]) {
      const canvas = document.createElement('canvas'); canvas.width = width; canvas.height = height
      const ctx = canvas.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, width, height)
      ctx.fillStyle = '#111'; for (let x = 0; x < 200; x += 2) ctx.fillRect(x, 0, 1, 100)
      const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'))
      const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer()))].map(n => n.toString(16).padStart(2, '0')).join('')
      sources.push({ width, height, hash })
      transfer.items.add(new File([blob], `${width}x${height}.png`, { type: 'image/png' }))
    }
    document.querySelector('canvas.interactive').dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: transfer, clientX: 320, clientY: 300 }))
    return sources
  })
}
async function run() {
  await mkdir(output, { recursive: true })
  const profile = await mkdtemp(join(tmpdir(), 'mura-main-board-'))
  await launch(profile)
  assert.equal(await page.evaluate(() => typeof window.require), 'undefined')
  assert.ok(await page.evaluate(() => window.desktop.getVersion()))
  const preferences = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.getLastWebPreferences())
  assert.equal(preferences.sandbox, true); assert.equal(preferences.contextIsolation, true); assert.equal(preferences.nodeIntegration, false)
  passed('Source-built editor loads from local files with secure desktop settings')

  const sources = await drop(); await count(2)
  const stored = await page.evaluate(async () => Promise.all(Object.values(window.trial.api.getFiles()).map(async file => {
    const blob = await (await fetch(file.dataURL)).blob(), bitmap = await createImageBitmap(blob)
    const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer()))].map(n => n.toString(16).padStart(2, '0')).join('')
    const record = { width: bitmap.width, height: bitmap.height, hash }; bitmap.close(); return record
  })))
  assert.deepEqual(stored, sources)
  assert.ok((await state()).elements.every(e => Math.max(e.width, e.height) <= 480))
  await page.locator('.excalidraw').focus(); await page.keyboard.press('Control+z'); await count(0)
  await page.keyboard.press('Control+Shift+z'); await count(2)
  passed('Original image bytes, initial fitting, and batch undo/redo', sources)
  passed('Wheel zoom and fine Ctrl-wheel', await verifyNavigation(page))

  await page.getByLabel('Grid mode').selectOption('adaptive')
  for (const zoom of [0.25, 1, 4]) {
    await page.evaluate(zoom => window.trial.api.updateScene({ appState: { zoom: { value: zoom } } }), zoom)
    await page.waitForFunction(size => window.trial.api.getAppState().gridSize === size, 20 / zoom)
  }
  await page.getByLabel('Grid mode').selectOption('off')
  passed('Adaptive grid tracks zoom through public API')

  await page.evaluate(() => {
    const api = window.trial.api, e = api.getSceneElements()[0]
    api.updateScene({ appState: { selectedElementIds: { [e.id]: true } } })
  })
  await page.getByRole('button', { name: 'Details', exact: true }).click()
  await page.getByRole('button', { name: 'Copy original PNG', exact: true }).click()
  await page.getByRole('button', { name: 'Details', exact: true }).click()
  await page.getByRole('status').filter({ hasText: 'Original PNG copied' }).waitFor()
  const clipboardSize = await app.evaluate(async ({ clipboard, nativeImage }) => {
    const items = await clipboard.read(), item = items.find(item => item.types.includes('image/png'))
    return nativeImage.createFromBuffer(Buffer.from(await (await item.getType('image/png')).arrayBuffer())).getSize()
  })
  assert.deepEqual(clipboardSize, { width: 3840, height: 2160 })
  // Windows/Chromium may re-encode PNGs; the import must preserve the bytes
  // actually delivered by the clipboard, not the pre-clipboard PNG encoding.
  const clipboardPNG = await page.evaluate(async () => {
    const item = (await navigator.clipboard.read()).find(item => item.types.includes('image/png'))
    const blob = await item.getType('image/png'), bitmap = await createImageBitmap(blob)
    const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer()))].map(n => n.toString(16).padStart(2, '0')).join('')
    const result = { width: bitmap.width, height: bitmap.height, hash }; bitmap.close(); return result
  })
  await page.mouse.click(900, 650, { button: 'right' })
  await page.getByTestId('paste').click(); await count(3)
  const menuImage = await page.evaluate(async () => {
    const api = window.trial.api, element = api.getSceneElements().at(-1)
    const blob = await (await fetch(api.getFiles()[element.fileId].dataURL)).blob(), bitmap = await createImageBitmap(blob)
    const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer()))].map(n => n.toString(16).padStart(2, '0')).join('')
    const result = { width: bitmap.width, height: bitmap.height, hash }; bitmap.close(); return result
  })
  assert.deepEqual(menuImage, clipboardPNG)
  await page.locator('.excalidraw').focus(); await page.keyboard.press('Control+v'); await count(4)
  await page.keyboard.press('Control+c')
  await page.waitForFunction(async () => (await navigator.clipboard.readText()).includes('excalidraw/clipboard'))
  // Upstream scene paste requires the pointer over the canvas, not the copy button.
  await page.mouse.move(900, 650)
  await page.keyboard.press('Control+v'); await count(5)
  passed('Original PNG clipboard, keyboard/context-menu image paste, and internal scene copying')

  // A real text-edit gesture exercises bundled font loading, not just API insertion.
  await page.keyboard.press('Escape')
  await page.evaluate(() => window.trial.api.updateScene({ appState: { zoom: { value: 1 }, scrollX: 0, scrollY: 0 } }))
  await page.keyboard.press('t'); await page.mouse.click(700, 500); await page.keyboard.type('Mura offline note'); await page.keyboard.press('Escape')
  await page.waitForFunction(() => window.trial.api.getSceneElements().some(e => e.type === 'text' && e.text === 'Mura offline note'))
  await page.evaluate(() => document.fonts.ready)
  assert.ok(await page.evaluate(() => document.fonts.check('20px Excalifont')))
  passed('Text editing loads bundled fonts without a CDN')

  // Exercise the scoped security overrides in the actual emitted dependency tree.
  const assetDir = join(__dirname, '../out/renderer/assets'), assetNames = await readdir(assetDir)
  let converter
  for (const name of assetNames.filter(name => /^dist-.*\.js$/.test(name))) {
    if ((await readFile(join(assetDir, name), 'utf8')).includes('parseMermaidToExcalidraw,')) converter = name
  }
  const katex = assetNames.find(name => /^katex-.*\.js$/.test(name))
  assert.ok(converter && katex, 'Expected bundled diagram dependencies')
  const diagram = await page.evaluate(async ({ converter, katex }) => {
    const { parseMermaidToExcalidraw } = await import(`./assets/${converter}`)
    const { default: math } = await import(`./assets/${katex}`)
    const result = await parseMermaidToExcalidraw('flowchart TD\n A[Reference] --> B[Board]')
    return { count: result.elements.length, ids: result.elements.map(e => e.id), math: math.renderToString('x^2').includes('katex') }
  }, { converter, katex })
  assert.ok(diagram.count >= 3 && diagram.math)
  assert.equal(new Set(diagram.ids).size, diagram.count)
  passed('Updated diagram and math dependencies execute in the built app', diagram)

  const projectRoot = await mkdtemp(join(tmpdir(), 'mura-board-project-'))
  await app.evaluate(({ dialog }, path) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] }) }, projectRoot)
  await page.getByRole('button', { name: 'Save project as...', exact: true }).click()
  await page.getByRole('status').filter({ hasText: /^Saved$/ }).waitFor()
  const saved = await state()
  await app.close(); app = null; await launch(profile)
  await page.getByRole('status').filter({ hasText: 'Project opened' }).waitFor()
  const reopened = await state()
  const normalize = elements => JSON.parse(JSON.stringify(elements.map(e => ({ ...e, boundElements: e.boundElements || [] }))))
  assert.deepEqual(normalize(reopened.elements), normalize(saved.elements)); assert.deepEqual(reopened.files, saved.files)
  assert.deepEqual(reopened.appState, saved.appState)
  passed('Project scene, copied originals and local camera survive a built-app restart')

  await page.evaluate(() => {
    const api = window.trial.api, e = api.getSceneElements().find(e => e.customData?.sourceWidth === 6000)
    api.updateScene({ elements: [{ ...e, x: 0, y: 0, width: 3000, height: 2000, version: e.version + 1, versionNonce: 2468 }],
      appState: { zoom: { value: 2 }, scrollX: 160, scrollY: 110, selectedElementIds: {} } })
  })
  await page.waitForTimeout(200)
  const detail = await page.evaluate(() => {
    const row = document.querySelector('canvas.static').getContext('2d').getImageData(320, 230, 160, 1).data
    return [...new Set(Array.from({ length: 160 }, (_, i) => row[i * 4]))].sort((a, b) => a - b)
  })
  assert.deepEqual(detail, [17, 255]); passed('6000x4000 original retains native-pixel stripe detail', detail)
  report.renderer = await verifyRenderer(app, page, output, true)
  passed('Source patch preserves colors, transforms, alpha, clipping and PNG export')
  assert.deepEqual(report.errors, []); assert.deepEqual(report.remoteRequests, [])
  await page.screenshot({ path: join(output, 'verified-board.png') })
  report.ok = true
}
run().catch(async error => {
  report.failure = error.stack; console.error(error); process.exitCode = 1
  if (page && !page.isClosed()) await page.screenshot({ path: join(output, 'failure.png') }).catch(() => {})
}).finally(async () => {
  if (app) await app.evaluate(({ app }) => app.exit())
  await writeFile(join(output, 'result.json'), JSON.stringify(report, null, 2))
})
