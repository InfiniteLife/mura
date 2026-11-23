// Hidden, isolated SDK fixture. Exercise the real editor with generated PNGs;
// substitute just the original-image transport and system clipboard.
const assert = require('node:assert/strict')
const { mkdtemp } = require('node:fs/promises')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const { inflateSync } = require('node:zlib')
const { before, after, test } = require('node:test')
const { _electron } = require('playwright')

let app, page
before(async () => {
  const profile = await mkdtemp(join(tmpdir(), 'mura-sdk-images-'))
  const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE; delete env.ELECTRON_RENDERER_URL
  app = await _electron.launch({ executablePath: require('electron'), env,
    args: [process.env.MURA_CHECK_APP_ROOT || join(__dirname, '../..'), `--user-data-dir=${profile}`, '--verify-board'] })
  page = await app.firstWindow()
  await page.waitForFunction(() => window.trial)
  await page.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 16; canvas.height = 12
    const ctx = canvas.getContext('2d'); ctx.fillStyle = '#17b05a'; ctx.fillRect(0, 0, 16, 12)
    const src = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src')
    const sdk = window.sdkImages = { reads: [], loads: [], inlineLoads: 0, png: canvas.toDataURL(), clipboard: '', fail: false }
    const key = url => typeof url === 'string' && url.startsWith('mura-asset://fixture/') && url.split('/').pop()
    Object.defineProperty(HTMLImageElement.prototype, 'src', { ...src, set(url) {
      const id = key(url)
      if (id) sdk.loads.push({ id, cors: this.crossOrigin })
      if (url === sdk.png) sdk.inlineLoads++
      src.set.call(this, id === 'broken' ? 'data:image/png;base64,AAAA' : id ? sdk.png : url)
    } })
    const fetch = window.fetch.bind(window)
    const read = FileReader.prototype.readAsDataURL
    FileReader.prototype.readAsDataURL = function (blob) {
      if (sdk.readerFails && blob.type === 'image/png') {
        queueMicrotask(() => this.dispatchEvent(new ProgressEvent('error')))
        return
      }
      return read.call(this, blob)
    }
    window.fetch = (url, ...rest) => {
      const id = key(url)
      if (!id) return fetch(url, ...rest)
      sdk.reads.push(id)
      return sdk.fail ? Promise.resolve(new Response(null, { status: 404 })) : fetch(sdk.png)
    }
    Object.defineProperty(navigator.clipboard, 'writeText', { value: async text => { sdk.clipboard = text } })
    const { api, restoreElements } = window.trial
    const img = (id, fileId, x) => ({ id, fileId, type: 'image', status: 'saved', scale: [1, 1], x, y: 100, width: 100, height: 75 })
    const width = api.getAppState().width
    api.addFiles([...['visible', 'near', 'far', 'unselected'].map(id => ({
      id, dataURL: 'mura-asset://fixture/' + id, created: 1, mimeType: 'image/png',
    })), { id: 'inline', dataURL: sdk.png, created: 1, mimeType: 'image/png' }])
    sdk.elements = restoreElements([img('margin', 'near', width + 12), img('front', 'visible', 100),
      img('repeat', 'visible', 10010), img('distant', 'far', 10140), img('unused', 'unselected', -30000),
      { type: 'rectangle', id: 'box', x: 10090, y: 180, width: 10, height: 10 }, img('embedded', 'inline', 80000)], null)
    sdk.show = scrollX => api.updateScene({ elements: sdk.elements, appState: { scrollX, scrollY: 0, zoom: { value: 1 } } })
    sdk.painted = x => {
      const s = api.getAppState(), c = document.querySelector('canvas.static'), r = c.getBoundingClientRect()
      const p = c.getContext('2d').getImageData((x + s.scrollX) * s.zoom.value * c.width / r.width, 125 * s.zoom.value * c.height / r.height, 1, 1).data
      return p[0] === 23 && p[1] === 176 && p[2] === 90
    }
    sdk.select = () => {
      api.updateScene({ appState: { selectedElementIds: { distant: true, box: true } } })
      document.querySelector('.excalidraw').focus()
    }
    sdk.show(0)
  })
})
after(async () => {
  if (app) {
    await app.evaluate(({ app, dialog }) => { dialog.showMessageBox = async () => ({ response: 1 }); app.exit() }).catch(() => {})
    await app.close().catch(() => {})
  }
})

test('only viewport originals decode; pan/return repaints and reset releases residency', async () => {
  await page.waitForFunction(() => window.sdkImages.loads.some(x => x.id === 'near'))
  const initial = await page.evaluate(() => window.sdkImages.loads)
  assert.deepEqual(initial.map(x => x.id), ['visible', 'near'])
  assert.ok(initial.every(x => x.cors === 'anonymous'))
  await page.waitForFunction(() => window.sdkImages.inlineLoads === 1)
  await page.evaluate(() => window.sdkImages.show(-10000))
  await page.waitForFunction(() => window.sdkImages.loads.some(x => x.id === 'far'))
  assert.equal(await page.evaluate(() => window.sdkImages.loads.filter(x => x.id === 'visible').length), 1, 'shared visible image retained')
  await page.evaluate(() => window.sdkImages.show(0))
  await page.waitForFunction(() => window.sdkImages.loads.filter(x => x.id === 'near').length === 2)
  await page.evaluate(() => { window.trial.api.resetScene(); window.sdkImages.show(0) })
  await page.waitForFunction(() => window.sdkImages.loads.filter(x => x.id === 'visible').length === 2)
  await page.waitForFunction(() => window.sdkImages.painted(125))
})

test('a warm reset reuses completed originals and respects a smaller byte budget', async () => {
  const reset = (scrollX, budget) => page.evaluate(([x, projectImageBudget]) => {
    window.trial.api.resetScene({ resetLoadingState: false, projectImageBudget })
    window.sdkImages.show(x)
  }, [scrollX, budget])
  await reset(-10000, 8192)
  await page.waitForFunction(() => window.sdkImages.painted(10165))
  const count = await page.evaluate(() => window.sdkImages.loads.length)
  await reset(0, 8192)
  await page.waitForFunction(() => window.sdkImages.painted(125))
  assert.equal(await page.evaluate(() => window.sdkImages.loads.length), count)
  await reset(-10000, 100)
  await page.waitForFunction(() => window.sdkImages.painted(10165))
  assert.equal(await page.evaluate(() => window.sdkImages.loads.length), count + 2)
})

test('native mixed clipboard JSON includes only selected original bytes', async () => {
  await page.evaluate(() => { window.sdkImages.reads = []; window.sdkImages.select() })
  await page.keyboard.press('Control+c')
  await page.waitForFunction(() => window.sdkImages.clipboard.includes('excalidraw/clipboard'))
  const { reads, clipboard, png } = await page.evaluate(() => window.sdkImages)
  assert.deepEqual(reads, ['far'])
  assert.deepEqual(Object.keys(JSON.parse(clipboard).files), ['far'])
  assert.equal(JSON.parse(clipboard).files.far.dataURL, png)
})

test('an embedded PNG contains portable original bytes, not the project capability', async () => {
  const { bytes, png } = await page.evaluate(async () => {
    const { api, exportToBlob } = window.trial, { png, elements } = window.sdkImages
    const blob = await exportToBlob({ elements: elements.filter(e => e.id === 'distant'), files: api.getFiles(),
      appState: { exportEmbedScene: true } })
    return { bytes: Array.from(new Uint8Array(await blob.arrayBuffer())), png }
  })
  const chunk = require('png-chunks-extract')(Uint8Array.from(bytes)).find(c => c.name === 'tEXt')
  const encoded = JSON.parse(require('png-chunk-text').decode(chunk.data).text)
  const scene = JSON.parse(inflateSync(Buffer.from(encoded.encoded, 'latin1')).toString())
  assert.deepEqual(Object.keys(scene.files), ['far'])
  assert.equal(scene.files.far.dataURL, png)
})

test('native SVG export embeds only the selected original', async () => {
  await page.evaluate(() => { window.sdkImages.show(-10000); window.sdkImages.select(); window.sdkImages.reads = []; window.sdkImages.clipboard = '' })
  await page.locator('canvas.interactive').click({ position: { x: 180, y: 125 }, button: 'right' })
  await page.getByRole('menuitem', { name: 'Drawing actions...' }).click()
  await page.getByTestId('copyAsSvg').click()
  await page.waitForFunction(() => window.sdkImages.clipboard.includes('<svg'), undefined, { timeout: 4000 })
  const { clipboard, png, reads } = await page.evaluate(() => window.sdkImages)
  assert.deepEqual(reads, ['far'])
  assert.ok(clipboard.includes(png))
  assert.ok(!clipboard.includes('mura-asset:'))
})

test('failed original retrieval on cut preserves selected items', async () => {
  await page.evaluate(() => { window.sdkImages.select(); window.sdkImages.fail = true; window.sdkImages.reads = [] })
  await page.keyboard.press('Control+x')
  await page.waitForFunction(() => window.trial.api.getAppState().errorMessage || !window.trial.api.getSceneElements().some(e => e.id === 'distant'))
  assert.deepEqual(await page.evaluate(() => window.trial.api.getSceneElements().filter(e => ['distant', 'box'].includes(e.id)).map(e => e.id)), ['distant', 'box'])
})

test('successful native cut writes the original before removing the selection', async () => {
  await page.evaluate(() => {
    window.trial.api.updateScene({ appState: { errorMessage: null } })
    window.sdkImages.select(); window.sdkImages.fail = false; window.sdkImages.readerFails = true
  })
  await page.keyboard.press('Control+x')
  await page.waitForFunction(() => window.trial.api.getAppState().errorMessage || !window.trial.api.getSceneElements().some(e => e.id === 'distant'))
  assert.ok(await page.evaluate(() => window.trial.api.getSceneElements().some(e => e.id === 'distant')), 'a FileReader error is not a successful copy')
  await page.evaluate(() => {
    window.trial.api.updateScene({ appState: { errorMessage: null } })
    window.sdkImages.select(); window.sdkImages.readerFails = false; window.sdkImages.clipboard = ''
  })
  await page.keyboard.press('Control+x')
  await page.waitForFunction(() => !window.trial.api.getSceneElements().some(e => e.id === 'distant'), undefined, { timeout: 4000 })
  const { clipboard, png } = await page.evaluate(() => window.sdkImages)
  assert.equal(JSON.parse(clipboard).files.far.dataURL, png)
})

test('a deferred decode error is shown without changing saved element status or looping', async () => {
  await page.evaluate(() => {
    const { api, restoreElements } = window.trial
    const broken = { ...window.sdkImages.elements[1], id: 'broken-image', fileId: 'broken' }
    api.addFiles([{ id: 'broken', dataURL: 'mura-asset://fixture/broken', mimeType: 'image/png', created: 1 }])
    api.updateScene({ elements: restoreElements([broken], null), appState: { scrollX: 0, scrollY: 0 } })
  })
  await page.waitForFunction(() => window.trial.api.getAppState().errorMessage?.includes('broken'))
  await page.evaluate(() => window.trial.api.updateScene({ appState: { errorMessage: null, scrollX: 1 } }))
  await page.waitForFunction(() => window.trial.api.getAppState().scrollX === 1)
  const evidence = await page.evaluate(() => ({ status: window.trial.api.getSceneElements()[0].status, loads: window.sdkImages.loads.filter(x => x.id === 'broken').length }))
  assert.deepEqual(evidence, { status: 'saved', loads: 1 })
})
