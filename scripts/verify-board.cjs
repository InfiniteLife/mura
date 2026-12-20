// Built-app check with temporary profiles, generated fixtures and an isolated clipboard.
const assert = require('node:assert/strict')
const { execFile } = require('node:child_process')
const { promisify } = require('node:util')
const { _electron } = require('playwright')
const { mkdtemp, mkdir, writeFile, readdir, readFile } = require('node:fs/promises')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const { hiddenFrameArgs, enableHiddenFrames } = require('./fixtures/hidden-frames.cjs')
const { verifyNavigation } = require('../experiments/excalidraw/verify-navigation.cjs')
const { verifyRenderer } = require('../experiments/excalidraw/verify-renderer.cjs')
const pin = require('../vendor/excalidraw/upstream.json')
const output = join(__dirname, '../output/playwright/main-board')
const report = { date: new Date().toISOString(), checks: [], errors: [], remoteRequests: [] }
let app, page
const passed = (name, evidence) => { report.checks.push({ name, evidence }); console.log(`PASS ${name}`) }
const state = () => page.evaluate(() => window.trial.read())
const savedContent = () => page.evaluate(async () => {
  const snapshot = window.trial.read(), files = {}
  for (const [id, file] of Object.entries(snapshot.files)) {
    const response = await fetch(file.dataURL)
    if (!response.ok) throw new Error('Could not read restored original')
    files[id] = { id, mimeType: file.mimeType, created: file.created,
      hash: Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', await response.arrayBuffer()))) }
  }
  return { ...snapshot, files }
})
const count = n => page.waitForFunction(n => window.trial.api.getSceneElements().length === n, n)
async function launch(profile) {
  const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE; delete env.ELECTRON_RENDERER_URL
  app = await _electron.launch({ executablePath: require('electron'), args: [join(__dirname, '..'), `--user-data-dir=${profile}`, '--verify-board', ...hiddenFrameArgs], env })
  page = await app.firstWindow(); page.setDefaultTimeout(10000)
  await enableHiddenFrames(page)
  page.on('pageerror', error => report.errors.push(error.message))
  page.on('console', message => { if (message.type() === 'error') report.errors.push(message.text()) })
  page.on('request', request => { if (/^https?:/.test(request.url())) report.remoteRequests.push(request.url()) })
  await page.waitForFunction(() => window.trial)
  assert.equal(await page.evaluate(() => window.trial.revision), pin.revision)
  assert.ok(page.url().startsWith('file:///'))
}
async function verifyCanvasMenu() {
  const canvas = page.locator('canvas.interactive')
  const menu = page.locator('.excalidraw .context-menu')
  const view = () => page.evaluate(() => {
    const { scrollX, scrollY, zoom } = window.trial.api.getAppState()
    return { scrollX, scrollY, zoom: zoom.value }
  })
  const box = await canvas.boundingBox(), original = await view()
  const right = box.x + box.width, bottom = box.y + box.height
  const centerX = box.x + box.width / 2, centerY = box.y + box.height / 2
  async function check(x, y) {
    await page.mouse.click(x, y)
    await page.mouse.click(x, y, { button: 'right' })
    await menu.waitFor()
    await page.waitForFunction(() => document.activeElement?.matches('.excalidraw .popover'))
    const bounds = await menu.boundingBox()
    assert.deepEqual(await canvas.boundingBox(), box, 'Opening the menu moved the canvas')
    assert.deepEqual(await view(), original)
    assert.ok(bounds.x >= box.x && bounds.x + bounds.width <= right &&
      bounds.y >= box.y && bounds.y + bounds.height <= bottom, 'Menu clipped by canvas edge')
    await page.keyboard.press('Escape')
    await menu.waitFor({ state: 'hidden' })
    assert.deepEqual(await canvas.boundingBox(), box)
    return bounds
  }
  const size = await check(centerX, centerY)
  // Overrun the edges by less than the toolbar/sidebar offsets, not just at the corners.
  await check(centerX, bottom - size.height + box.y / 2)
  await check(right - size.width + Math.min(box.x / 2, size.width / 2), centerY)
  await check(centerX, bottom - 8)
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

  await verifyCanvasMenu()
  passed('Empty canvas context menu fits without moving the board')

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
  passed('Wheel zoom and fine Ctrl-wheel', await verifyNavigation(page, 0.01))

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
    Object.defineProperty(navigator.clipboard, 'write', { configurable: true, value: async items => { window.boardClipboard = items } })
  })
  await page.getByRole('button', { name: 'Details', exact: true }).click()
  await page.getByRole('button', { name: 'Copy original PNG', exact: true }).click()
  await page.getByRole('button', { name: 'Details', exact: true }).click()
  await page.getByRole('status').filter({ hasText: 'Original PNG copied' }).waitFor()
  const clipboardPNG = await page.evaluate(async () => {
    const item = window.boardClipboard.find(item => item.types.includes('image/png'))
    const blob = await item.getType('image/png'), bitmap = await createImageBitmap(blob)
    const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer()))].map(n => n.toString(16).padStart(2, '0')).join('')
    const result = { width: bitmap.width, height: bitmap.height, hash }; bitmap.close(); return result
  })
  assert.deepEqual(clipboardPNG, sources[0])
  await promisify(execFile)(process.execPath, [join(__dirname, 'verify-image-clipboard.cjs')])
  passed('Original PNG bytes, keyboard copy and private scene/context-menu paste using an isolated clipboard')

  // A real text-edit gesture exercises bundled font loading, not just API insertion.
  await page.locator('.excalidraw').focus()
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
  const saved = await savedContent()
  await app.close(); app = null; await launch(profile)
  await page.getByRole('status').filter({ hasText: 'Project opened' }).waitFor()
  const reopened = await savedContent()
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
