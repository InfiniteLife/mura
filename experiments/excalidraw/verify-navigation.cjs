const assert = require('node:assert/strict')

async function verifyNavigation(page, minZoom = 0.1) {
  const camera = () => page.evaluate(() => {
    const { scrollX, scrollY, zoom, offsetLeft, offsetTop } = window.trial.api.getAppState()
    return { scrollX, scrollY, zoom: zoom.value, offsetLeft, offsetTop }
  })
  const reset = async (zoom = 1) => {
    await page.evaluate(zoom => window.trial.api.updateScene({ appState: { zoom: { value: zoom }, scrollX: 37, scrollY: -23 } }), zoom)
    await page.waitForFunction(zoom => {
      const s = window.trial.api.getAppState()
      return s.zoom.value === zoom && s.scrollX === 37 && s.scrollY === -23
    }, zoom)
  }
  const pointer = { x: 900, y: 650 }
  const atPointer = s => ({ x: (pointer.x - s.offsetLeft) / s.zoom - s.scrollX,
    y: (pointer.y - s.offsetTop) / s.zoom - s.scrollY })
  const wheel = async (delta, fine = false) => {
    const before = await camera()
    await page.mouse.move(pointer.x, pointer.y)
    if (fine) await page.keyboard.down('Control')
    try {
      await page.mouse.wheel(0, delta)
      await page.waitForFunction(z => window.trial.api.getAppState().zoom.value !== z, before.zoom, { timeout: 3000 })
    } finally { if (fine) await page.keyboard.up('Control') }
    const after = await camera(), a = atPointer(before), b = atPointer(after)
    assert.ok(Math.abs(a.x - b.x) < 0.00001 && Math.abs(a.y - b.y) < 0.00001, 'Zoom must stay anchored under the pointer')
    return after.zoom
  }

  await reset()
  const normal = await wheel(-100)
  assert.ok(normal > 1, 'Plain wheel must zoom in, not pan')
  assert.ok(Math.abs(await wheel(100) - 1) < 0.00001, 'Opposite wheel movement must zoom back out')
  await reset()
  const fine = await wheel(-100, true)
  assert.ok(fine > 1 && fine < normal, 'Ctrl-wheel must zoom more finely')
  assert.ok(Math.abs(Math.log(fine) / Math.log(normal) - 0.2) < 0.0001)

  await page.keyboard.down('Space'); await page.mouse.down()
  const beforePan = await camera()
  await page.mouse.move(pointer.x + 80, pointer.y + 40, { steps: 5 })
  await page.mouse.up(); await page.keyboard.up('Space')
  const afterPan = await camera()
  assert.ok(Math.abs(afterPan.scrollX - beforePan.scrollX - 80 / beforePan.zoom) < 0.001)
  assert.equal(afterPan.zoom, beforePan.zoom)

  // Synthetic events cover alternate wheel units and clamping; above uses real input.
  const dispatch = (deltaY, deltaMode, selector = 'canvas.interactive') => page.locator(selector).first().dispatchEvent('wheel', {
    deltaY, deltaMode, clientX: pointer.x, clientY: pointer.y, bubbles: true, cancelable: true
  })
  await reset()
  await dispatch(-100, 1)
  await page.waitForFunction(() => window.trial.api.getAppState().zoom.value > 2)
  await reset(29)
  await dispatch(-100, 2)
  await page.waitForFunction(() => window.trial.api.getAppState().zoom.value === 30)
  await dispatch(100, 2)
  await page.waitForFunction(min => window.trial.api.getAppState().zoom.value === min, minZoom)
  await reset()
  await dispatch(-100, 0, '.excalidraw button')
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  assert.equal((await camera()).zoom, 1, 'Wheel over editor controls must not zoom the board')
  return { normal, fine, pointerAnchored: true, spacePan: true, zoomLimits: [minZoom, 30] }
}
exports.verifyNavigation = verifyNavigation

// Reuse the running trial server, but never attach to the user's window or profile.
if (require.main === module) {
  const { _electron } = require('playwright')
  const { mkdtemp, mkdir, writeFile } = require('node:fs/promises')
  const { tmpdir } = require('node:os')
  const { join } = require('node:path')
  let app
  ;(async () => {
    assert.ok((await fetch('http://127.0.0.1:3002')).ok, 'Start the trial dev server first')
    const profile = await mkdtemp(join(tmpdir(), 'mura-navigation-'))
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE
    app = await _electron.launch({ executablePath: require('electron'), args: [__dirname, `--user-data-dir=${profile}`], env })
    const page = await app.firstWindow()
    page.setDefaultTimeout(5000)
    await page.waitForFunction(() => window.trial)
    const evidence = await verifyNavigation(page)
    assert.equal(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.getZoomFactor()), 1)
    const output = join(__dirname, '../../output/playwright/excalidraw-navigation')
    await mkdir(output, { recursive: true })
    await writeFile(join(output, 'result.json'), JSON.stringify({ date: new Date().toISOString(), ok: true, ...evidence }, null, 2))
    console.log('PASS wheel zoom, fine Ctrl-wheel, cursor anchor, Space-pan, limits, and UI isolation', evidence)
  })().catch(error => { console.error(error); process.exitCode = 1 }).finally(async () => { if (app) await app.close() })
}
