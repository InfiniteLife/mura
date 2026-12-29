// Count public SDK scene notifications, not FPS. Only the hidden test window and a generated draft are used.
const assert = require('node:assert/strict')
const { mkdtemp, rm } = require('node:fs/promises')
const { tmpdir } = require('node:os')
const { dirname, join } = require('node:path')
const { _electron } = require('playwright')
const { enableHiddenFrames, hiddenFrameArgs } = require('./fixtures/hidden-frames.cjs')

async function run() {
  const profile = await mkdtemp(join(tmpdir(), 'mura-camera-updates-'))
  const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE; delete env.ELECTRON_RENDERER_URL
  let app
  try {
    app = await _electron.launch({ executablePath: require('electron'),
      args: [process.env.MURA_CHECK_APP_ROOT || join(__dirname, '..'), '--verify-board', '--user-data-dir=' + profile, ...hiddenFrameArgs], env })
    const page = await app.firstWindow()
    await enableHiddenFrames(page); await page.waitForFunction(() => window.trial)
    const result = await page.evaluate(async () => {
      const api = window.trial.api, frames = (n = 3) => new Promise(resolve => {
        const tick = () => --n ? requestAnimationFrame(tick) : resolve(); requestAnimationFrame(tick)
      })
      const dataURL = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII='
      const elements = window.trial.restoreElements(Array.from({ length: 32 }, (_, i) => ({
        id: 'camera-' + i, type: 'image', fileId: 'camera-fixture', x: (i % 8) * 48, y: Math.floor(i/8) * 48,
        width: 36, height: 36, scale: [1,1], status:'saved',
      })), null)
      api.addFiles([{ id:'camera-fixture', dataURL, mimeType:'image/png', created:1 }])
      api.updateScene({ elements }); await frames(12)
      // A fast hidden frame clock can outrun the initial debounced editor refresh.
      // Let startup settle before counting just the controlled camera steps.
      await new Promise(resolve => setTimeout(resolve, 600))
      const canvas = document.querySelector('canvas.interactive'), box = canvas.getBoundingClientRect()
      const pan = [], wheel = [], percentages = []
      let calls = 0, burst
      const off = api.onChange(() => { calls++ })
      try {
        for (let i = 0; i < 6; i++) {
          const before = calls
          api.updateScene({ appState: { scrollX: api.getAppState().scrollX + 4 } })
          await frames(); pan.push(calls - before)
        }
        for (let i = 0; i < 6; i++) {
          const before = calls, old = api.getAppState().zoom.value
          canvas.dispatchEvent(new WheelEvent('wheel', { deltaY:-100, metaKey:true, clientX:box.left+120, clientY:box.top+80, bubbles:true, cancelable:true }))
          await frames(); const zoom = api.getAppState().zoom.value
          if (zoom <= old) throw Error('Wheel did not change the camera')
          const text = document.querySelector('.zoom-value').textContent
          if (text !== Math.round(zoom * 100) + '%') throw Error('Zoom readout disagrees with the camera')
          percentages.push(text); wheel.push(calls - before)
        }
        const start = api.getAppState().zoom.value
        for (let i = 0; i < 5; i++) canvas.dispatchEvent(new WheelEvent('wheel', { deltaY:-100, clientX:box.left+120, clientY:box.top+80, bubbles:true, cancelable:true }))
        await frames(); burst = api.getAppState().zoom.value / start
      } finally { off() }
      return { pan, wheel, percentages, burst }
    })
    console.log(JSON.stringify(result))
    assert.ok(result.pan.every(n => n === 1), 'Expected one SDK notification per controlled pan')
    assert.ok(result.wheel.every(n => n === 1), 'A wheel step must not notify the entire scene again to update the zoom readout')
    assert.ok(Math.abs(result.burst - 1.1 ** 5) < 1e-4, 'Wheel steps that arrive before the editor renders must all count')
    const box = await page.locator('canvas.interactive').boundingBox()
    const x = Math.round(box.x + 120), y = Math.round(box.y + 80)
    const anchor = () => page.evaluate(({ x, y }) => {
      const s = window.trial.api.getAppState()
      return [(x - s.offsetLeft) / s.zoom.value - s.scrollX, (y - s.offsetTop) / s.zoom.value - s.scrollY]
    }, { x, y })
    const before = await anchor()
    await page.mouse.move(x, y)
    await page.mouse.wheel(0, 6000)
    await page.waitForFunction(() => window.trial.api.getAppState().zoom.value === 0.01 && document.querySelector('.zoom-value').textContent === '1%')
    assert.ok((await anchor()).every((v, i) => Math.abs(v - before[i]) < 1e-6), 'Zoom floor must stay anchored to the pointer')
    await page.mouse.wheel(0, -100)
    await page.waitForFunction(() => document.querySelector('.zoom-value').textContent === '1.1%')
    await page.evaluate(() => document.querySelector('.excalidraw').focus())
    await page.keyboard.press('ControlOrMeta+=')
    await page.waitForFunction(() => window.trial.api.getAppState().zoom.value === 0.021)
    await page.keyboard.press('ControlOrMeta+-')
    await page.waitForFunction(() => window.trial.api.getAppState().zoom.value === 0.011)
    await page.evaluate(() => {
      const { api, restoreElements } = window.trial
      const elements = restoreElements([{ id: 'wide', type: 'rectangle', x: 0, y: 0,
        width: api.getAppState().width * 20, height: 100 }], null)
      api.updateScene({ elements })
      api.scrollToContent(elements, { fitToViewport: true, viewportZoomFactor: 1, animate: false })
    })
    await page.waitForFunction(() => window.trial.api.getAppState().zoom.value === 0.05)
  } finally {
    if (app) { await app.evaluate(({ app }) => app.exit(0)).catch(() => {}); await app.close().catch(() => {}) }
    if (dirname(profile) === tmpdir()) await rm(profile, { recursive:true, force:true, maxRetries:4, retryDelay:100 })
  }
}
run().catch(error => { console.error(error); process.exitCode = 1 })
