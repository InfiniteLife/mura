// One generated board, a hidden real desktop session, real wheel and middle-drag input.
const assert = require('node:assert/strict')
const { mkdtemp, mkdir, realpath, rm } = require('node:fs/promises')
const { tmpdir } = require('node:os')
const { basename, dirname, join } = require('node:path')
const { _electron } = require('playwright')
const { hiddenFrameArgs, enableHiddenFrames } = require('./fixtures/hidden-frames.cjs')

async function seed() {
  const { api, restoreElements } = window.trial, w = api.getAppState().width
  const files = {}, elements = []
  for (let n = 0; n < 16; n++) {
    const c = document.createElement('canvas')
    c.width = n ? 16 : 4096; c.height = n ? 16 : 1024
    const ctx = c.getContext('2d')
    ctx.fillStyle = n ? 'rgb(' + n * 12 + ',100,30)' : '#192d10'
    ctx.fillRect(0, 0, c.width, c.height)
    if (!n) {
      ctx.fillStyle = '#eb2d10'
      for (let x = 1; x < c.width; x += 2) ctx.fillRect(x, 0, 1, c.height)
      // Leave the sampled stripes untouched; make a small band less compressible than a flat swatch.
      const band = ctx.createImageData(c.width, 128)
      let seed = 317
      for (let i = 0; i < band.data.length; i += 4) {
        seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5
        band.data[i] = seed & 255; band.data[i + 1] = (seed >>> 8) & 255; band.data[i + 2] = (seed >>> 16) & 255; band.data[i + 3] = 255
      }
      ctx.putImageData(band, 0, c.height - band.height)
    }
    const id = 'nav-' + n
    files[id] = { id, created: 1, mimeType: 'image/png', dataURL: c.toDataURL() }
    elements.push({ id, fileId: id, type: 'image', status: 'saved', scale: [1, 1], y: 4,
      x: n === 0 ? -480 : n === 1 ? Math.ceil(w / 8) + 40 : 10000 + n * 1000,
      width: n ? 32 : 512, height: n ? 32 : 128, customData: { sourceWidth: c.width, sourceHeight: c.height } })
  }
  const doc = await window.desktop.createProject({ elements: restoreElements(elements, null), files,
    appState: { scrollX: 0, scrollY: 0, zoom: { value: 8 }, theme: 'light', viewBackgroundColor: '#ffffff' } })
  return Object.values(doc.snapshot.files).map(f => [f.id, new URL(f.dataURL).pathname.split('/')[1]])
}

function observe(files) {
  const names = new Map(files.map(([id, name]) => [name, id]))
  const identify = url => names.get(String(url).split('/')[3])
  const p = window.navProbe = { loads: [], frames: [], inputs: [], phase: 'open' }
  const src = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src')
  Object.defineProperty(HTMLImageElement.prototype, 'src', { ...src, set(value) {
    const id = identify(value)
    if (id) p.loads.push({ id, phase: p.phase })
    src.set.call(this, value)
  } })
  for (const event of ['wheel', 'pointermove']) addEventListener(event, e => {
    if (e.isTrusted && (e.type === 'wheel' || e.buttons === 4)) p.inputs.push({ type: e.type, t: performance.now(), phase: p.phase })
  }, true)
  localStorage.setItem('mura-grid-mode', 'off'); localStorage.setItem('mura-details', 'false')
  p.attach = () => {
    const c = document.querySelector('canvas.static'), ctx = c.getContext('2d')
    const bootstrap = ctx.setTransform, scale = ctx.scale, draw = ctx.drawImage
    let pass
    function finish() {
      if (!pass) return
      const row = pass
      pass = undefined
      row.drawMs = Math.round((performance.now() - row.t) * 10) / 10
      if (row.phase === 'return' && row.visible && !p.firstSharpReturn) {
        row.sharp = p.sharp()
        p.firstReturn ??= row
        if (row.sharp) p.firstSharpReturn = row
      }
      p.frames.push(row)
    }
    p.sharp = () => {
      const s = window.trial.api.getAppState(), z = s.zoom.value
      if (Math.abs(z - 8) > 0.00001 || c.width !== c.clientWidth) return false
      const left = (-480 + s.scrollX) * z, right = left + 512 * z, top = (4 + s.scrollY) * z
      const x = Math.max(0, Math.ceil(left)) + 2, y = Math.max(0, Math.ceil(top)) + 8
      if (x + 32 > Math.min(c.width, right) || y >= Math.min(c.height, top + 128 * z)) return false
      const pixels = ctx.getImageData(x, y, 32, 1).data
      for (let i = 0; i < 32; i++) {
        const expected = Math.round(x - left + i) % 2 ? 235 : 25, at = i * 4
        if (Math.abs(pixels[at] - expected) > 1 || pixels[at + 1] !== 45 || pixels[at + 2] !== 16 || pixels[at + 3] !== 255) return false
      }
      return true
    }
    ctx.setTransform = function(...args) { finish(); return bootstrap.apply(this, args) }
    ctx.scale = function(x, y) {
      const s = window.trial.api.getAppState()
      // The pinned static renderer resets the transform, applies DPR=1, then camera zoom.
      if (!pass && x === y && x > 1 && Math.abs(x - s.zoom.value) < 0.000001 && this.getTransform().isIdentity) {
        pass = { t: performance.now(), phase: p.phase, zoom: x, scroll: s.scrollX, original: false,
          visible: (32 + s.scrollX) * x >= 36 }
        queueMicrotask(finish)
      }
      return scale.call(this, x, y)
    }
    ctx.drawImage = function(source, ...args) {
      if (pass && source instanceof HTMLImageElement && identify(source.src) === 'nav-0') {
        pass.original = source.naturalWidth === 4096 && source.naturalHeight === 1024
      }
      return draw.call(this, source, ...args)
    }
  }
}

async function run() {
  const temp = await mkdtemp(join(tmpdir(), 'mura-nav-')), project = join(temp, 'project')
  await mkdir(project)
  const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE; delete env.ELECTRON_RENDERER_URL; delete env.MURA_LEGACY_BOARD
  const app = await _electron.launch({ executablePath: require('electron'), env, args: [
    process.env.MURA_CHECK_APP_ROOT || join(__dirname, '..'), '--user-data-dir=' + join(temp, 'profile'), '--verify-board', '--force-device-scale-factor=1', ...hiddenFrameArgs,
  ] })
  try {
    const page = await app.firstWindow(), requests = []
    page.setDefaultTimeout(10000)
    await enableHiddenFrames(page)
    assert.equal(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isVisible()), false)
    await app.evaluate(({ dialog }, root) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [root] }) }, project)
    await page.waitForFunction(() => window.trial?.api.getAppState().width > 0)
    const files = await page.evaluate(seed), a = new Map(files).get('nav-0')
    assert.match(a, /^[a-f0-9]{64}\.png$/)
    page.on('request', r => { if (r.url().includes('/' + a + '/')) requests.push(r.url()) })
    await page.addInitScript(observe, files); await page.reload()
    await page.waitForFunction(() => window.trial?.api.getSceneElements().some(e => e.id === 'nav-0'))
    await page.evaluate(() => window.navProbe.attach())
    await page.waitForFunction(() => window.navProbe.sharp())
    const canvas = await page.locator('canvas.interactive').boundingBox()
    const pos = dx => [Math.round(canvas.x + dx * canvas.width), Math.round(canvas.y + canvas.height / 2)]
    await page.mouse.move(...pos(0.15))
    await page.evaluate(() => { window.navProbe.phase = 'wheel' })
    for (const dy of [-100, -100, 100, 100]) {
      const before = await page.evaluate(() => ({ zoom: window.trial.api.getAppState().zoom.value, paints: window.navProbe.frames.length }))
      await page.mouse.wheel(0, dy)
      await page.waitForFunction(before => window.navProbe.frames.slice(before.paints).some(f => f.zoom === window.trial.api.getAppState().zoom.value) &&
        Math.abs(window.trial.api.getAppState().zoom.value - before.zoom) > 0.1, before)
    }
    await page.waitForFunction(() => window.navProbe.sharp())
    // Coalesced input may omit one of the eight moves. Keep every intermediate
    // camera displacement at integer device pixels so 1:1 stripes are unambiguous.
    const [startX, y] = pos(0.8), endX = startX - 8 * Math.floor(canvas.width * 0.64 / 8)
    const drag = async (from, to, steps) => {
      await page.mouse.move(from, y); await page.mouse.down({ button: 'middle' })
      await page.mouse.move(to, y, { steps }); await page.mouse.up({ button: 'middle' })
    }
    await page.evaluate(() => { window.navProbe.phase = 'away' })
    await drag(startX, endX, 8)
    await page.waitForFunction(() => (32 + window.trial.api.getAppState().scrollX) * 8 < -96 &&
      window.navProbe.loads.some(e => e.id === 'nav-1'))
    const beforeReturn = requests.length
    await page.evaluate(() => { window.navProbe.phase = 'return' })
    // A single fast drag can bring the image straight from outside the preload margin back onscreen.
    await drag(endX, startX, 1)
    await page.waitForFunction(() => window.navProbe.firstSharpReturn && window.navProbe.sharp()).catch(async error => {
      const detail = await page.evaluate(() => {
        const p = window.navProbe, { scrollX, scrollY, zoom } = window.trial.api.getAppState()
        return { scrollX, scrollY, zoom, sharp: p.sharp(), loads: p.loads, first: p.firstReturn, frames: p.frames.slice(-5) }
      })
      throw new Error(error.message + '\nReturn diagnostics: ' + JSON.stringify(detail))
    })
    const report = await page.evaluate(() => {
      const p = window.navProbe, wheels = p.inputs.filter(e => e.type === 'wheel')
      const wheel = p.frames.filter(f => f.phase === 'wheel'), pan = p.frames.filter(f => f.phase === 'away')
      const returnInput = p.inputs.find(e => e.type === 'pointermove' && e.phase === 'return').t
      return { fixture: '4096x1024 PNG; 1 source pixel per canvas pixel at 800%',
        trustedWheels: wheels.length, trustedPanMoves: p.inputs.filter(e => e.type === 'pointermove').length,
        wheelPaints: wheel.length, panPaints: pan.length,
        wheelToPaintMs: wheels.map(e => Math.round(wheel.find(f => f.t >= e.t).t - e.t)),
        panPaintGapsMs: pan.slice(1).map((f, i) => Math.round(f.t - pan[i].t)),
        maxStaticDrawMs: Math.max(...[...wheel, ...pan].map(f => f.drawMs)),
        wheelOriginal: wheel.some(f => f.visible) && wheel.filter(f => f.visible).every(f => f.original),
        firstReturningDraw: p.firstReturn.original, returnToSharpMs: Math.round(p.firstSharpReturn.t - returnInput),
        firstReturningPixels: p.firstReturn.sharp, finalPixels: p.sharp(), assignments: p.loads.filter(e => e.id === 'nav-0') }
    })
    report.initialRequests = beforeReturn
    report.returningRequests = requests.length - beforeReturn
    console.log(JSON.stringify(report, null, 2))
    assert.equal(report.trustedWheels, 4); assert.ok(report.trustedPanMoves > 0)
    assert.ok(report.initialRequests > 0, 'The initial original request must be observable')
    assert.ok(report.wheelPaints > 0 && report.panPaints > 0 && report.wheelOriginal)
    assert.ok(report.firstReturningDraw && report.firstReturningPixels, 'The first return paint must draw the full original, not a blank placeholder')
    assert.equal(report.assignments.length, 1, 'A return within the budget must reuse the loaded image instead of assigning its source again')
    assert.equal(report.returningRequests, 0, 'No repeat transfer on a warm return')
  } finally {
    await app.evaluate(({ app }) => app.exit()).catch(() => {}); await app.close().catch(() => {})
    const path = await realpath(temp)
    if (dirname(path) === await realpath(tmpdir()) && basename(path).startsWith('mura-nav-')) {
      await rm(path, { recursive: true, force: true, maxRetries: 4, retryDelay: 150 })
    }
  }
}
run().catch(error => { console.error(error); process.exitCode = 1 })
