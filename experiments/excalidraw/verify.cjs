// Bounded interaction probe, not a performance benchmark. Replaces the OS clipboard.
const assert = require('node:assert/strict')
const { mkdir, mkdtemp, writeFile } = require('node:fs/promises')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const { _electron } = require('playwright')
const { serve } = require('./launch.cjs')
const { verifyRenderer } = require('./verify-renderer.cjs')
const patched = process.argv.includes('--renderer-patch')
const output = join(__dirname, '../../output/playwright', patched ? 'excalidraw-patched' : 'excalidraw')
const report = { date: new Date().toISOString(), sdk: '0.18.1', patched, checks: [], console: [] }
let app, page, server

async function launch(profile, stock = false) {
  const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE
  app = await _electron.launch({ executablePath: require('electron'),
    args: [__dirname, `--user-data-dir=${profile}`, ...(stock ? ['--stock'] : [])], env, timeout: 25000 })
  page = await app.firstWindow()
  page.setDefaultTimeout(10000)
  page.on('pageerror', error => report.console.push(String(error)))
  page.on('console', message => { if (message.type() === 'error') report.console.push(message.text()) })
  await page.waitForFunction(() => window.trial)
  await page.locator('canvas.interactive').waitFor()
  assert.equal(await page.evaluate(() => globalThis.__MURA_RENDERER_PATCH__ || false), patched ? 'direct-image-v1' : false)
}
async function state() { return page.evaluate(() => window.trial.read()) }
async function count(n) { await page.waitForFunction(n => window.trial.api.getSceneElements().length === n, n) }
async function screen(name) { await page.screenshot({ path: join(output, `${name}.png`) }) }
function passed(name, evidence) { report.checks.push({ name, evidence }); console.log(`PASS ${name}`, evidence || '') }

async function drop(fixtures) {
  return page.evaluate(async fixtures => {
    const transfer = new DataTransfer(), sources = []
    for (const [width, height, color] of fixtures) {
      const canvas = document.createElement('canvas'); canvas.width = width; canvas.height = height
      const ctx = canvas.getContext('2d'); ctx.fillStyle = color; ctx.fillRect(0, 0, width, height)
      ctx.fillStyle = '#fff'; ctx.font = `${Math.round(width / 12)}px sans-serif`; ctx.fillText(`${width} x ${height}`, width / 15, height / 2)
      ctx.fillStyle = '#111'; for (let x = 0; x < 200; x += 2) ctx.fillRect(x, 0, 1, 100)
      const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'))
      const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer()))].map(n => n.toString(16).padStart(2, '0')).join('')
      sources.push({ width, height, hash })
      transfer.items.add(new File([blob], `${width}x${height}.png`, { type: 'image/png' }))
    }
    document.querySelector('canvas.interactive').dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: transfer, clientX: 320, clientY: 300 }))
    return sources
  }, fixtures)
}
async function files() {
  return page.evaluate(async () => Promise.all(Object.values(window.trial.api.getFiles()).map(async file => {
    const blob = await (await fetch(file.dataURL)).blob(), bitmap = await createImageBitmap(blob)
    const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer()))].map(n => n.toString(16).padStart(2, '0')).join('')
    const value = { id: file.id, width: bitmap.width, height: bitmap.height, hash }; bitmap.close(); return value
  })))
}
async function point(id, u = 0.5, v = 0.5) {
  return page.evaluate(({ id, u, v }) => {
    const s = window.trial.api.getAppState(), e = window.trial.api.getSceneElements().find(e => e.id === id)
    return { x: (e.x + e.width * u + s.scrollX) * s.zoom.value + s.offsetLeft,
      y: (e.y + e.height * v + s.scrollY) * s.zoom.value + s.offsetTop }
  }, { id, u, v })
}
async function clickImage(id) { const p = await point(id); await page.mouse.click(p.x, p.y) }
async function drag(id, dx, dy, u = 0.5, v = 0.5) {
  const p = await point(id, u, v)
  await page.mouse.move(p.x, p.y); await page.mouse.down()
  await page.mouse.move(p.x + dx, p.y + dy, { steps: 8 }); await page.mouse.up()
}

async function run() {
  await mkdir(output, { recursive: true })
  server = await serve(patched)
  await launch(await mkdtemp(join(tmpdir(), 'mura-excalidraw-stock-')), true)
  const stockSource = await drop([[3840, 2160, '#446f8c'], [640, 480, '#7c5263']])
  await count(1)
  await page.waitForFunction(() => Object.keys(window.trial.api.getFiles()).length === 1)
  const stockFiles = await files()
  assert.equal(stockFiles.length, 1)
  assert.equal(stockFiles[0].width, 1440)
  assert.notEqual(stockFiles[0].hash, stockSource[0].hash)
  passed('Stock importer downsamples and takes only first dropped file', stockFiles)
  await screen('stock-import')
  await app.close(); app = null

  const profile = await mkdtemp(join(tmpdir(), 'mura-excalidraw-adapter-'))
  await launch(profile)
  assert.equal(await page.evaluate(() => typeof window.require), 'undefined')
  const sources = await drop([[3840, 2160, '#446f8c'], [2400, 3600, '#7c5263'], [640, 480, '#4c7663']])
  await count(3)
  assert.deepEqual((await files()).map(({ id, ...f }) => f), sources)
  let data = await state()
  assert.ok(data.elements.every(e => Math.abs(Math.max(e.width, e.height) * data.appState.zoom.value - 480) < 0.01))
  passed('Batch import preserves PNG bytes/dimensions and fits to 480 screen pixels', sources)
  await screen('original-import')
  await page.locator('.excalidraw').focus()
  await page.keyboard.press('Control+z'); await count(0)
  await page.keyboard.press('Control+Shift+z'); await count(3)
  passed('One undo/redo covers the whole image batch')

  const first = data.elements[0].id
  await page.keyboard.press('Escape'); await clickImage(first)
  const beforeResize = (await state()).elements.find(e => e.id === first)
  await drag(first, -80, -45, 1, 1)
  const resized = (await state()).elements.find(e => e.id === first)
  assert.ok(resized.width < beforeResize.width - 30)
  assert.ok(Math.abs(resized.width / resized.height - 3840 / 2160) < 0.01)
  assert.deepEqual((await files()).map(({ id, ...f }) => f), sources)
  passed('Pointer resize preserves aspect ratio and original asset bytes')

  await app.evaluate(({ clipboard }) => clipboard.writeText('Mura clipboard sentinel'))
  await clickImage(first)
  await page.keyboard.press('Control+c')
  await page.waitForTimeout(400)
  const clipboardText = await app.evaluate(({ clipboard }) => clipboard.readText())
  assert.ok(clipboardText.includes('excalidraw/clipboard'))
  await page.keyboard.press('Control+v'); await count(4)
  passed('Real Ctrl+C/Ctrl+V duplicates an image internally', { pngAlsoPresent: await app.evaluate(({ clipboard }) => clipboard.has('image/png')) })

  await page.keyboard.press('Escape'); await clickImage(first)
  await page.getByRole('button', { name: 'Copy original PNG', exact: true }).click()
  await page.getByRole('status').filter({ hasText: 'Original PNG copied' }).waitFor()
  const clipboardSize = await app.evaluate(async ({ clipboard, nativeImage }) => {
    const items = await clipboard.read(), item = items.find(item => item.types.includes('image/png'))
    return nativeImage.createFromBuffer(Buffer.from(await (await item.getType('image/png')).arrayBuffer())).getSize()
  })
  assert.deepEqual(clipboardSize, { width: 3840, height: 2160 })
  passed('Custom Copy original PNG writes source resolution to OS clipboard', clipboardSize)
  await page.locator('.excalidraw').focus(); await page.keyboard.press('Control+v'); await count(5)
  const pasted = (await state()).elements.at(-1), pastedFile = (await files()).find(f => f.id === pasted.fileId)
  assert.equal(pastedFile.width, 3840); assert.equal(pastedFile.height, 2160)
  passed('Native PNG clipboard paste retains source dimensions')

  const camera = (await state()).appState
  await page.mouse.move(900, 650); await page.keyboard.down('Space'); await page.mouse.down()
  await page.mouse.move(1000, 700, { steps: 8 }); await page.mouse.up(); await page.keyboard.up('Space')
  assert.notEqual((await state()).appState.scrollX, camera.scrollX)
  await page.keyboard.down('Control'); await page.mouse.wheel(0, -200); await page.keyboard.up('Control')
  await page.waitForFunction(z => window.trial.api.getAppState().zoom.value !== z, camera.zoom.value)
  passed('Space-drag pans and Ctrl-wheel zooms')

  const beforeGrid = await state()
  await page.getByLabel('Grid mode').selectOption('fixed')
  const grids = []
  for (const zoom of [0.25, 1, 4]) {
    // Arrange an isolated image at a known position; measure actual pointer dragging.
    await page.evaluate(({ first, zoom }) => {
      const api = window.trial.api, all = api.getSceneElements()
      api.updateScene({ elements: all.map(e => ({ ...e, x: e.id === first ? 200 : 20000, y: 200, version: e.version + 1, versionNonce: Math.floor(Math.random() * 1e9) })),
        appState: { zoom: { value: zoom }, scrollX: 450 / zoom - 200, scrollY: 250 / zoom - 200,
          gridModeEnabled: true, gridSize: 20, objectsSnapModeEnabled: false, selectedElementIds: { [first]: true } } })
    }, { first, zoom })
    await drag(first, 33 * zoom, 47 * zoom, 0.1, 0.1)
    const element = (await state()).elements.find(e => e.id === first)
    grids.push({ zoom, x: element.x, y: element.y, gridSize: await page.evaluate(() => window.trial.api.getAppState().gridSize) })
    assert.equal(element.x, 240); assert.equal(element.y, 240)
    await screen(`grid-${zoom}`)
  }
  passed('Stock grid snaps to fixed 20 world units at 25%, 100%, 400%', grids)

  await page.getByLabel('Grid mode').selectOption('adaptive')
  const adaptive = []
  for (const zoom of [0.25, 1, 4]) {
    await page.evaluate(({ first, zoom }) => {
      const api = window.trial.api
      api.updateScene({ elements: api.getSceneElements().map(e => ({ ...e, x: e.id === first ? 200 : 20000, y: 200, version: e.version + 1, versionNonce: Math.floor(Math.random() * 1e9) })),
        appState: { zoom: { value: zoom }, scrollX: 450 / zoom - 200, scrollY: 250 / zoom - 200, selectedElementIds: { [first]: true } } })
    }, { first, zoom })
    const size = 20 / zoom
    await page.waitForFunction(size => window.trial.api.getAppState().gridSize === size, size)
    await drag(first, 33 * zoom, 47 * zoom, 0.1, 0.1)
    const element = (await state()).elements.find(e => e.id === first)
    assert.equal(element.x, Math.round(233 / size) * size)
    assert.equal(element.y, Math.round(247 / size) * size)
    adaptive.push({ zoom, gridSize: size, x: element.x, y: element.y })
    await screen(`adaptive-grid-${zoom}`)
  }
  passed('Custom zoom-adaptive grid changes actual pointer snapping via public API', adaptive)
  await page.getByLabel('Grid mode').selectOption('off')

  await page.evaluate(beforeGrid => {
    const api = window.trial.api
    api.updateScene({ elements: beforeGrid.elements.map(e => ({ ...e, version: e.version + 100, versionNonce: Math.floor(Math.random() * 1e9) })),
      appState: { gridModeEnabled: false, zoom: { value: 1 }, scrollX: 0, scrollY: 0, selectedElementIds: {} } })
  }, beforeGrid)
  await page.getByRole('button', { name: 'Add 3D probe', exact: true }).click()
  await page.locator('.cube-view canvas').waitFor()
  const cube = await page.locator('.cube-view').boundingBox()
  await page.mouse.dblclick(cube.x + cube.width / 2, cube.y + cube.height / 2)
  await page.getByRole('button', { name: 'Rotate cube (0)', exact: true }).click()
  await page.getByRole('button', { name: 'Rotate cube (1)', exact: true }).waitFor()
  passed('Public renderEmbeddable hosts a clickable Three.js WebGL viewer')
  await screen('interactive-cube')

  await page.getByRole('button', { name: 'Save trial snapshot', exact: true }).click()
  await page.getByRole('status').filter({ hasText: 'Snapshot saved' }).waitFor()
  const saved = await state()
  await app.close(); app = null
  await launch(profile)
  await page.getByRole('status').filter({ hasText: 'Snapshot loaded' }).waitFor()
  const reopened = await state()
  // SDK restore normalizes an empty boundElements list from null to [].
  const normalized = elements => elements.map(e => ({ ...e, boundElements: e.boundElements || [] }))
  assert.deepEqual(normalized(reopened.elements), normalized(saved.elements))
  assert.deepEqual(reopened.files, saved.files)
  assert.deepEqual(reopened.appState, saved.appState)
  passed('Explicit IndexedDB snapshot survives full Electron restart: scene/assets/camera')
  await screen('reopened')

  // At one source pixel per device pixel, compare identical fine stripes in
  // small and 24 MP images. This distinguishes retained files from display detail.
  const detail = []
  for (const [width, height] of [[640, 480], [6000, 4000]]) {
    const previousCount = (await state()).elements.length
    const [source] = await drop([[width, height, '#ffffff']]); await count(previousCount + 1)
    const stored = (await files()).find(file => file.hash === source.hash)
    assert.ok(stored); assert.equal(stored.width, width); assert.equal(stored.height, height)
    await page.evaluate(({ width, height }) => {
      const api = window.trial.api, element = api.getSceneElements().at(-1)
      // Integer world geometry and a common zoom avoid fractional-padding
      // resampling as a confounder. Both sources display at native resolution.
      const zoom = 2 / devicePixelRatio
      api.updateScene({ elements: api.getSceneElements().map(e => ({ ...e, x: e.id === element.id ? 0 : 20000, y: 0,
        ...(e.id === element.id ? { width: width / 2, height: height / 2 } : {}),
        version: e.version + 1, versionNonce: Math.floor(Math.random() * 1e9) })),
        appState: { zoom: { value: zoom }, scrollX: 320 / zoom, scrollY: 220 / zoom,
          selectedElementIds: {}, activeEmbeddable: null, shouldCacheIgnoreZoom: false } })
    }, { width, height })
    await page.waitForTimeout(500)
    const measurement = await page.evaluate(() => {
      const canvas = document.querySelector('canvas.static'), dpr = devicePixelRatio
      const pixels = canvas.getContext('2d').getImageData(Math.round(320 * dpr) + 10, Math.round(220 * dpr) + 20, 160, 1).data
      const values = Array.from({ length: 160 }, (_, i) => pixels[i * 4])
      return { dpr, adjacentContrastMean: values.slice(1).reduce((sum, v, i) => sum + Math.abs(v - values[i]), 0) / 159,
        distinctRedLevels: new Set(values).size, sample: values.slice(0, 20) }
    })
    detail.push({ width, height, ...measurement })
    await screen(`detail-${width}`)
  }
  report.detail = detail
  console.log('DETAIL', detail)
  assert.ok(detail[0].adjacentContrastMean > 100)
  if (patched) {
    assert.equal(detail[1].adjacentContrastMean, detail[0].adjacentContrastMean)
    assert.equal(detail[1].distinctRedLevels, 2)
    passed('Patched large image retains the same native-pixel stripe detail as the small image', detail)
  } else {
    assert.ok(detail[1].adjacentContrastMean < detail[0].adjacentContrastMean * 0.9)
    passed('Detected high-resolution display detail loss despite original asset preservation', detail)
  }
  report.renderer = await verifyRenderer(app, page, output, patched)
  passed(patched ? 'Patched pixel colors, transforms, compositing, clipping, export' : 'Measured stock dark-mode color error', report.renderer)
  report.console = [...new Set(report.console)]
  const isBlockedFontFallback = e => e.startsWith("Loading the font 'https://esm.sh/")
  report.knownFontFallbackWarnings = report.console.filter(isBlockedFontFallback).length
  assert.deepEqual(report.console.filter(e => !isBlockedFontFallback(e)), [])
  report.ok = true
}
run().catch(async error => {
  report.ok = false; report.failure = String(error.stack || error); console.error(error)
  if (page && !page.isClosed()) {
    await screen('failure').catch(() => {})
    report.visibleText = await page.locator('body').innerText().catch(() => '')
  }
  process.exitCode = 1
}).finally(async () => {
  if (app) await app.close()
  if (server) await server.close()
  await writeFile(join(output, 'result.json'), JSON.stringify(report, null, 2))
})
