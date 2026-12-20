// Bounded built-app probe. Only generated originals, temporary projects and hidden windows.
const assert = require('node:assert/strict')
const { createHash, randomUUID } = require('node:crypto')
const { mkdir, mkdtemp, realpath, rm, writeFile } = require('node:fs/promises')
const { tmpdir } = require('node:os')
const { basename, dirname, join } = require('node:path')
const { crc32, deflateSync } = require('node:zlib')
const { _electron } = require('playwright')
const { hiddenFrameArgs, enableHiddenFrames } = require('./fixtures/hidden-frames.cjs')

const repo = join(__dirname, '..'), size = 1024, perBoard = 16, far = 4096
const name = index => `Media ${index + 1}`
const json = (path, value) => writeFile(path, JSON.stringify(value, null, 2))

function pngChunk(type, bytes) {
  const header = Buffer.alloc(8), checksum = Buffer.alloc(4)
  header.writeUInt32BE(bytes.length); header.write(type, 4)
  checksum.writeUInt32BE(crc32(bytes, crc32(header.subarray(4))))
  return Buffer.concat([header, bytes, checksum])
}

// Board and slot colors distinguish a fully sharp but *wrong* original from the intended one.
function originalPng(board, slot) {
  const row = Buffer.alloc(1 + size * 3), pixels = Buffer.alloc(row.length * size), header = Buffer.alloc(13)
  for (let x = 0; x < size; x++) row.set([x % 2 ? 235 : 25, 45 + board * 75, 16 + slot * 13], 1 + x * 3)
  let noise = 1234567 + 37 * (board * perBoard + slot)
  for (let y = 0; y < size; y++) {
    // A small non-compressible band keeps IPC/encoded storage meaningful, without large fixtures.
    if (y >= size - 128) for (let x = 1; x < row.length; x++) {
      noise ^= noise << 13; noise ^= noise >>> 17; noise ^= noise << 5; row[x] = noise & 255
    }
    row.copy(pixels, y * row.length)
  }
  header.writeUInt32BE(size); header.writeUInt32BE(size, 4); header[8] = 8; header[9] = 2
  return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]), pngChunk('IHDR', header),
    pngChunk('IDAT', deflateSync(pixels, { level: 1 })), pngChunk('IEND', Buffer.alloc(0))])
}

async function seed(page, temp, profile) {
  const root = join(temp, 'Project'), project = randomUUID(), ids = [randomUUID(), randomUUID(), randomUUID()]
  for (const path of [join(root, 'boards'), join(root, 'assets'), join(root, '.mura-local'), join(profile, 'project-views')]) await mkdir(path, { recursive: true })
  await json(join(root, 'project.json'), { format: 'mura-project', version: 1, id: project, name: 'Demand originals',
    boards: ids.map((id, i) => ({ id, name: name(i), folderId: null })), folders: [] })
  const signatures = [], hashes = new Set(); let compressedBytes = 0
  for (const [board, id] of ids.entries()) {
    const assets = {}, items = []
    for (let slot = 0; slot < perBoard; slot++) {
      const bytes = originalPng(board, slot), hash = createHash('sha256').update(bytes).digest('hex')
      const data = 'data:image/png;base64,' + bytes.toString('base64')
      signatures.push(data.length + ':' + data.slice(-72)); hashes.add(hash); compressedBytes += bytes.length
      await writeFile(join(root, 'assets', `${hash}.png`), bytes)
      assets[hash] = { hash, mimeType: 'image/png', created: 1 }
      items.push({ id: `media-${board}-${slot}`, type: 'image', x: slot < 2 ? [-148,142][slot] : far + 2048 * (slot - 2),
        y: -30, width: 256, height: 256, fileId: hash, scale: [1,1], status: 'saved',
        customData: { name: `Reference ${board}-${slot}.png`, sourceWidth: size, sourceHeight: size } })
    }
    items.push({ id: `target-${board}`, type: 'rectangle', x: 116, y: 80, width: 18, height: 18,
      backgroundColor: '#cc8844', fillStyle: 'solid', roughness: 0 })
    const elements = await page.evaluate(items => window.trial.restoreElements(items, null), items)
    await json(join(root, 'boards', `${id}.json`), { format: 'mura-board', version: 1, id, assets, elements, viewBackgroundColor: '#ffffff' })
    await json(join(profile, 'project-views', `${project}-${id}.json`), { scrollX: 0, scrollY: 0, zoom: { value: 4 }, theme: 'dark' })
  }
  assert.equal(hashes.size, 3 * perBoard); assert.equal(new Set(signatures).size, 3 * perBoard)
  await json(join(profile, 'last-project.json'), { root, boardId: ids[0] })
  return { signatures, compressedBytes }
}

// Don't keep an image or a base64 URL alive just to count it. WeakRefs are probed after GC.
function installProbe(signatures) {
  const lookup = new Set(signatures), native = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src')
  const probe = window.mediaProbe = { events: [], sources: new Set(), scan, weakImages: [], holdNext: false,
    homePainted: (ctx, board) => stripe(ctx, board, 0, 12, 96, -148 * 4) && stripe(ctx, board, 1, 142 * 4 + 12, 96, 142 * 4) }
  const fetch = window.fetch.bind(window), make = window.createImageBitmap.bind(window)
  window.fetch = async (url, options) => {
    if (typeof url === 'string' && url.startsWith('mura-asset://')) {
      probe.events.push('originalURL'); probe.sources.add(url)
      if (probe.holdNext) {
        probe.holdNext = false
        await new Promise(resolve => { probe.release = () => { delete probe.release; resolve() } })
      }
    }
    return fetch(url, options)
  }
  window.createImageBitmap = async (...args) => {
    const image = await make(...args)
    if (args[0] instanceof Blob) probe.weakImages.push(new WeakRef(image))
    return image
  }
  Object.defineProperty(HTMLImageElement.prototype, 'src', { ...native, set(value) {
    const url = String(value), protocol = url.startsWith('mura-asset://')
    const key = protocol ? url : url.length + ':' + url.slice(-72)
    if (!protocol && !lookup.has(key)) return native.set.call(this, value)
    probe.events.push(protocol ? 'originalURL' : 'inline'); probe.sources.add(key); probe.weakImages.push(new WeakRef(this))
    native.set.call(this, value)
  } })
  localStorage.setItem('mura-grid-mode', 'off'); localStorage.setItem('mura-details', 'false')
  function stripe(ctx, board, slot, x, y, left) {
    const row = ctx.getImageData(x, y, 64, 1).data
    for (let i = 0; i < 64; i++) {
      const red = ((Math.round(x - left) + i) % 2) ? 235 : 25, p = i * 4
      if (row[p] !== red || row[p + 1] !== 45 + board * 75 || row[p + 2] !== 16 + slot * 13 || row[p + 3] !== 255) return false
    }
    return true
  }
  function scan(board, slots) {
    const api = window.trial?.api, elements = api?.getSceneElements(), canvas = document.querySelector('canvas.static')
    if (!canvas || !elements?.some(e => e.id === `target-${board}`)) return false
    const s = api.getAppState(), z = s.zoom.value
    if (z !== 4 || !canvas.clientWidth || !canvas.clientHeight) return false
    // One canvas pixel per original pixel; sample both sides of the viewport without hovering.
    const scale = canvas.width / canvas.clientWidth
    if (scale !== 1) throw Error(`Unexpected canvas pixel scale ${scale}`)
    for (const slot of slots) {
      const e = elements.find(e => e.id === `media-${board}-${slot}`)
      const left = (e.x + s.scrollX) * z, top = (e.y + s.scrollY) * z
      const x = Math.ceil(Math.max(0, left)) + 12, y = Math.ceil(Math.max(0, top)) + 96
      if (x + 64 > Math.min(canvas.width, left + e.width * z) || y >= Math.min(canvas.height, top + e.height * z)) return false
      if (!stripe(canvas.getContext('2d'), board, slot, x, y, left)) return false
    }
    return true
  }
}

const frames = (page, count = 5) => page.evaluate(count => new Promise(resolve => {
  const tick = () => --count ? requestAnimationFrame(tick) : resolve(); requestAnimationFrame(tick)
}), count)
const waitPixels = (page, board, slots) => page.waitForFunction(({ board, slots }) => window.mediaProbe.scan(board, slots), { board, slots })
const loadCount = page => page.evaluate(() => window.mediaProbe.events.length)

async function memory(app, cdp) {
  const metrics = await app.evaluate(({ app, BrowserWindow }) => {
    const renderer = BrowserWindow.getAllWindows()[0].webContents.getOSProcessId()
    return app.getAppMetrics().filter(p => p.pid === renderer || ['Browser','GPU'].includes(p.type)).map(p => ({
      process: p.pid === renderer ? 'Renderer' : p.type, workingKiB: p.memory.workingSetSize, privateKiB: p.memory.privateBytes,
    }))
  })
  return { processes: metrics, rendererHeap: await cdp.send('Runtime.getHeapUsage') }
}

async function switchBoard(page, board) {
  const before = await loadCount(page)
  const paintedMs = await page.evaluate(board => new Promise((resolve, reject) => {
    const probe = window.mediaProbe, proto = CanvasRenderingContext2D.prototype, draw = proto.drawImage
    const tab = [...document.querySelectorAll('.board-tabs [role=tab]')].find(t => t.textContent === `Media ${board + 1}`)
    if (!tab || tab.disabled || tab.getAttribute('aria-selected') === 'true') throw Error('Expected a different, available tab')
    const timeout = setTimeout(() => { proto.drawImage = draw; reject(Error(`No matching destination pixels on board ${board}`)) }, 12000)
    proto.drawImage = function(...args) {
      const result = draw.apply(this, args)
      if (this.canvas.matches?.('canvas.static') && probe.homePainted(this, board)) {
        const ms = Math.round(performance.now() - probe.start)
        proto.drawImage = draw; clearTimeout(timeout); resolve(ms)
      }
      return result
    }
    probe.previous = window.trial.api
    probe.start = performance.now(); tab.click()
  }), board)
  await page.waitForFunction(board => window.trial?.api.getSceneElements().some(e => e.id === `target-${board}`) && !document.querySelector('.board-tabs [aria-selected=true]')?.disabled, board, { polling: 5 })
  const target = await page.evaluate(board => {
    const probe = window.mediaProbe
    const api = window.trial.api, s = api.getAppState(), target = api.getSceneElements().find(e => e.id === `target-${board}`)
    const reusedEditor = api === probe.previous; delete probe.previous; delete probe.selectedAt
    if (s.selectedElementIds[target.id]) throw Error('Selection survived a switch before any click')
    const stop = api.onChange((_elements, state) => {
      if (state.selectedElementIds[target.id]) { probe.selectedAt = performance.now(); stop() }
    })
    return { reusedEditor, point: { x: s.offsetLeft + (target.x + target.width / 2 + s.scrollX) * s.zoom.value,
      y: s.offsetTop + (target.y + target.height / 2 + s.scrollY) * s.zoom.value } }
  }, board)
  // A real click on the vector in the gap, never the sampled images. Selection requires enabled editor input.
  await page.mouse.click(target.point.x, target.point.y)
  await page.waitForFunction(() => !!window.mediaProbe.selectedAt, null, { polling: 5 })
  const editableMs = await page.evaluate(() => Math.round(window.mediaProbe.selectedAt - window.mediaProbe.start))
  await frames(page)
  return { board, paintedMs, editableMs, reusedEditor: target.reusedEditor, assignments: await loadCount(page) - before }
}

async function demandChecks(page, candidate) {
  // Zoom out and back in while the pointer stays outside the editor.
  await page.mouse.move(2, 2)
  await page.evaluate(() => window.trial.api.updateScene({ appState: { zoom: { value: 1 } } })); await frames(page)
  const firstZoomPaint = await page.evaluate(() => new Promise((resolve, reject) => {
    const api = window.trial.api, ctx = document.querySelector('canvas.static').getContext('2d')
    const scale = ctx.scale, reset = ctx.setTransform, draw = ctx.drawImage, draws = new Map()
    let painting = false, done = false
    const finish = (error) => {
      if (done) return
      done = true; clearTimeout(timeout); delete ctx.drawImage; delete ctx.scale; delete ctx.setTransform
      if (error) reject(error); else resolve({ images: [...draws.values()], bothSharp: window.mediaProbe.scan(0, [0, 1]) })
    }
    const timeout = setTimeout(() => finish(Error('No first high-zoom paint')), 10000)
    // The pinned renderer bootstraps the static canvas and then applies the camera scale.
    // Examine this *first* render pass, before any subsequent clear or animation frame.
    ctx.scale = function(x, y) {
      if (!painting && x === 4 && y === 4 && this.getTransform().isIdentity) { painting = true; queueMicrotask(finish) }
      return scale.call(this, x, y)
    }
    ctx.setTransform = function(...args) { if (painting) finish(); return reset.apply(this, args) }
    ctx.drawImage = function(source, ...args) {
      const result = draw.call(this, source, ...args)
      if (painting) for (const slot of [0, 1]) {
        if (draws.has(slot)) continue
        const e = api.getSceneElements().find(e => e.id === `media-0-${slot}`), s = api.getAppState()
        const p = new DOMPoint(Math.max(0, (e.x + s.scrollX) * 4) + 12, Math.max(0, (e.y + s.scrollY) * 4) + 96).matrixTransform(this.getTransform().inverse())
        const [x, y, w = source.width, h = source.height] = args.length === 8 ? args.slice(4) : args
        if (p.x >= x && p.x < x + w && p.y >= y && p.y < y + h) draws.set(slot, { slot, source: source.constructor.name,
          width: source.naturalWidth ?? source.width, height: source.naturalHeight ?? source.height, sharp: window.mediaProbe.scan(0, [slot]) })
      }
      return result
    }
    api.updateScene({ appState: { zoom: { value: 4 } } })
  }))
  assert.deepEqual(firstZoomPaint, { images: [0, 1].map(slot => ({ slot, source: candidate ? 'ImageBitmap' : 'HTMLImageElement', width: size, height: size, sharp: true })), bothSharp: true }, 'First high-zoom paint must use both original rasters with exact stripe detail')
  const camera = scrollX => page.evaluate(scrollX => window.trial.api.updateScene({ appState: { scrollX } }), scrollX)
  const before = await loadCount(page)
  await camera(-far); await waitPixels(page, 0, [2]); await frames(page)
  const panned = await loadCount(page)
  await page.evaluate(far => {
    const api = window.trial.api
    api.updateScene({ elements: api.getSceneElements().map(e => e.id === 'media-0-3'
      ? { ...e, x: far + 142, version: e.version + 1, versionNonce: 19 } : e), captureUpdate: 'NEVER' })
  }, far)
  await waitPixels(page, 0, [3]); await frames(page)
  const moved = await loadCount(page)
  if (candidate) {
    assert.equal(panned - before, 1, 'Panning must load exactly the previously distant original')
    assert.equal(moved - panned, 1, 'An image moved into a stationary view must load exactly its original')
    // Finish one deliberately late SDK image request only after another tab is already painted.
    await page.evaluate(() => { window.mediaProbe.holdNext = true })
    await camera(-(far + 2048 * 8)); await page.waitForFunction(() => !!window.mediaProbe.release)
    await switchBoard(page, 1)
    await page.evaluate(() => window.mediaProbe.release()); await frames(page, 10)
    assert.ok(await page.evaluate(() => window.mediaProbe.scan(1, [0, 1])))
  }
  return { firstZoomPaint, pannedAssignments: panned - before, movedAssignments: moved - panned, lateSourceIsolated: candidate }
}

function assertViewportRetention(report) {
  assert.ok(report.resources.originalUrlAssignments > 0, 'Media-heavy saved boards must load scoped original URLs, not inline every asset')
  assert.equal(report.startupAssignments, 2, 'Only two initial images intersect the viewport')
  assert.deepEqual(report.rows.map(row => row.assignments), [2,2,0,0,0,0], 'First visits demand two originals; warm switches must reuse them')
  assert.equal(report.resources.protocolRequests, 6, 'No speculative original requests for the other 42 images')
  assert.equal(report.resources.distinctProtocolRequests, 6, 'Each visible original is requested once')
  assert.ok(report.resources.liveLoadedOriginalImages <= 6, 'Untouched originals should not be retained')
  assert.equal(report.resources.inlineFileCharacters, 0)
}

async function run() {
  const baseline = process.argv.includes('--baseline'), label = baseline ? 'baseline' : 'candidate'
  const output = join(repo, 'output', 'demand-originals'), temp = await mkdtemp(join(tmpdir(), 'mura-demand-')), profile = join(temp, 'profile')
  await mkdir(output, { recursive: true }); await mkdir(profile)
  await json(join(profile, 'tool-settings.json'), { showAll: false, imageGeneration: false })
  await json(join(profile, 'cache-settings.json'), { boardCount: 3, imageMemoryMiB: 256, fileMemoryMiB: 192, fileCount: 512 })
  const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE; delete env.ELECTRON_RENDERER_URL; delete env.MURA_LEGACY_BOARD
  const report = { label, perBoard, originalPixels: [size, size], cacheMiB: 256,
    paintedBoundary: 'Tab click through first static canvas draw with both exact destination stripe samples; not physical presentation',
    editableBoundary: 'Same tab click through SDK onChange confirming real pointer selection of the destination vector; includes input dispatch',
    rows: [], memory: {}, errors: [] }
  const app = await _electron.launch({ executablePath: require('electron'), env,
    args: [process.env.MURA_CHECK_APP_ROOT || repo, `--user-data-dir=${profile}`, '--verify-board', '--force-device-scale-factor=1',
      ...hiddenFrameArgs] })
  try {
    const page = await app.firstWindow(), originalRequests = []; page.setDefaultTimeout(15000)
    const cdp = await enableHiddenFrames(page)
    assert.equal(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isVisible()), false)
    page.on('pageerror', e => report.errors.push(e.message))
    page.on('request', request => {
      const url = request.url()
      if (url.startsWith('mura-asset://')) originalRequests.push(url)
      if (/^https?:/.test(url)) report.errors.push('Unexpected network request: ' + url)
    })
    await page.waitForFunction(() => window.trial)
    const fixture = await seed(page, temp, profile); report.compressedBytes = fixture.compressedBytes
    await page.addInitScript(installProbe, fixture.signatures); await page.reload()
    await waitPixels(page, 0, [0, 1]); await frames(page)
    report.hiddenFrameMs = await page.evaluate(async () => {
      const samples = []; let t = performance.now()
      for (let i = 0; i < 8; i++) { await new Promise(requestAnimationFrame); const now = performance.now(); samples.push(Math.round(now - t)); t = now }
      return samples
    })
    assert.ok(report.hiddenFrameMs.filter(ms => ms < 100).length >= 6, `Hidden frame cadence unsuitable for timings: ${report.hiddenFrameMs}`)
    report.startupAssignments = await loadCount(page); report.memory.opened = await memory(app, cdp)
    for (const [i, board] of [1,2,0,1,2,0].entries()) {
      const row = { kind: i < 2 ? 'first visit' : 'return', ...await switchBoard(page, board) }
      report.rows.push(row); report.memory[`switch${i+1}`] = await memory(app, cdp)
    }
    // Snapshot reachable original rasters separately from the natural per-switch samples.
    await cdp.send('HeapProfiler.collectGarbage')
    report.memory.afterGC = await memory(app, cdp)
    report.resources = await page.evaluate(() => {
      const p = window.mediaProbe, files = Object.values(window.trial.api.getFiles())
      const live = new Set(p.weakImages.map(i => i.deref()).filter(i => i instanceof ImageBitmap ? i.width === 1024 : i?.complete && i.naturalWidth === 1024))
      return { assignments: p.events.length, originalUrlAssignments: p.events.filter(t => t === 'originalURL').length,
        distinctSources: p.sources.size, liveLoadedOriginalImages: live.size, fileEntries: files.length,
        inlineFileCharacters: files.reduce((n, f) => n + (f.dataURL?.startsWith('data:') ? f.dataURL.length : 0), 0) }
    })
    report.resources.protocolRequests = originalRequests.length
    report.resources.distinctProtocolRequests = new Set(originalRequests).size
    if (!baseline) assertViewportRetention(report)
    report.viewport = await demandChecks(page, !baseline)
    assert.deepEqual(report.errors, []); report.ok = true
    console.log(JSON.stringify({ label, startup: report.startupAssignments, rows: report.rows, resources: report.resources, viewport: report.viewport }, null, 2))
  } catch (error) { report.failure = String(error.stack || error); throw error }
  finally {
    await app.evaluate(({ app }) => app.exit()).catch(() => {}); await app.close().catch(() => {})
    await json(join(output, `${label}.json`), report)
    const path = await realpath(temp)
    if (dirname(path) === await realpath(tmpdir()) && basename(path).startsWith('mura-demand-')) {
      await rm(path, { recursive: true, force: true, maxRetries: 3, retryDelay: 150 })
    }
  }
}

module.exports = { originalPng, assertViewportRetention }
if (require.main === module) run().catch(error => { console.error(error); process.exitCode = 1 })
