// Captures ClipboardItems in this disposable renderer without overwriting the OS clipboard.
const assert = require('node:assert/strict')
const { _electron } = require('playwright')
const { mkdtemp } = require('node:fs/promises')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
let app, page
async function run() {
  const profile = await mkdtemp(join(tmpdir(), 'mura-image-clipboard-'))
  const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE; delete env.ELECTRON_RENDERER_URL
  app = await _electron.launch({ executablePath: require('electron'), args: [process.env.MURA_CHECK_APP_ROOT || join(__dirname, '..'), `--user-data-dir=${profile}`, '--verify-board'], env })
  page = await app.firstWindow(); page.setDefaultTimeout(10000)
  await page.waitForFunction(() => window.trial)
  await page.evaluate(() => {
    window.copied = []
    Object.defineProperty(navigator.clipboard, 'write', { value: async items => { window.copied = items }, configurable: true })
    Object.defineProperty(navigator.clipboard, 'writeText', { value: async text => { window.copied = [new ClipboardItem({ 'text/plain': new Blob([text], { type: 'text/plain' }) })] }, configurable: true })
    Object.defineProperty(navigator.clipboard, 'read', { value: async () => window.copied, configurable: true })
    Object.defineProperty(navigator.clipboard, 'readText', { value: async () => window.copied[0]?.types.includes('text/plain') ? (await window.copied[0].getType('text/plain')).text() : '', configurable: true })
    const api = window.trial.api, c = document.createElement('canvas'); c.width = 800; c.height = 1200
    const ctx = c.getContext('2d'); ctx.fillStyle = '#ac8849'; ctx.fillRect(0, 0, c.width, c.height)
    api.addFiles([{ id: 'original', dataURL: c.toDataURL(), mimeType: 'image/png', created: 1 }])
    api.updateScene({ elements: window.trial.restoreElements([{ id: 'image', type: 'image', x: 320, y: 140, width: 160, height: 240, angle: 0.2, scale: [-1, 1], fileId: 'original', status: 'saved', customData: { name: 'Reference.png', sourceWidth: 800, sourceHeight: 1200, muraGenerationResult: { generatorId: 'origin', runId: 'run' } } }], null), appState: { selectedElementIds: { image: true } }, captureUpdate: 'NEVER' })
    api.history.clear(); document.querySelector('.excalidraw').focus()
  })
  await page.waitForFunction(() => window.trial.api.getAppState().selectedElementIds.image)
  await page.keyboard.press('Control+c')
  await page.waitForFunction(() => window.copied.length)
  const copied = await page.evaluate(async () => {
    const item = window.copied[0]
    const result = { types: item.types }
    if (item.types.includes('image/png')) {
      const bitmap = await createImageBitmap(await item.getType('image/png'))
      result.width = bitmap.width; result.height = bitmap.height; bitmap.close()
    }
    return result
  })
  assert.ok(copied.types.includes('image/png'), 'Ctrl+C must expose a real image to external applications, not only board JSON')
  assert.ok(!copied.types.includes('text/plain'), 'Internal scene JSON must not appear as ordinary pasted text')
  assert.deepEqual([copied.width, copied.height], [800, 1200])
  console.log('PASS Single-image Ctrl+C offers full-resolution PNG without JSON text')
  const bounds = await page.locator('canvas.interactive').boundingBox()
  await page.mouse.move(bounds.x + bounds.width - 100, bounds.y + bounds.height - 120)
  await page.evaluate(async () => {
    const data = new DataTransfer(); data.items.add(new File([await window.copied[0].getType('image/png')], 'image.png', { type: 'image/png' }))
    document.querySelector('.excalidraw').focus()
    document.querySelector('canvas.interactive').dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
  })
  await page.waitForFunction(() => window.trial.api.getSceneElements().length === 2)
  const images = await page.evaluate(() => window.trial.api.getSceneElements())
  for (const key of ['width', 'height', 'angle', 'scale', 'fileId', 'customData']) assert.deepEqual(images[1][key], images[0][key], `Internal paste preserves ${key}`)
  assert.notEqual(images[1].id, images[0].id)
  await page.keyboard.press('Control+z')
  await page.waitForFunction(() => window.trial.api.getSceneElements().length === 1)
  console.log('PASS Mura paste keeps displayed geometry, original file, name and generator provenance with new identity and Undo')
  const point = await page.evaluate(() => {
    const api = window.trial.api, image = api.getSceneElements()[0], state = api.getAppState()
    return { x: state.offsetLeft + (image.x + image.width / 2 + state.scrollX) * state.zoom.value, y: state.offsetTop + (image.y + image.height / 2 + state.scrollY) * state.zoom.value }
  })
  await page.mouse.click(point.x, point.y, { button: 'right' })
  await page.getByRole('menuitem', { name: 'Drawing actions...', exact: true }).click()
  await page.getByText('Paste', { exact: true }).click()
  await page.waitForFunction(() => window.trial.api.getSceneElements().length === 2)
  assert.equal(await page.evaluate(() => window.trial.api.getSceneElements()[1].customData.name), 'Reference.png')
  await page.keyboard.press('Control+z')
  await page.waitForFunction(() => window.trial.api.getSceneElements().length === 1)
  console.log('PASS Native context-menu Paste also restores image board properties')
  await page.mouse.move(bounds.x + bounds.width - 100, bounds.y + bounds.height - 120)
  await page.evaluate(async () => {
    const c = document.createElement('canvas'); c.width = 96; c.height = 64
    const ctx = c.getContext('2d'); ctx.fillStyle = '#4283a4'; ctx.fillRect(0, 0, 96, 64)
    const blob = await new Promise(resolve => c.toBlob(resolve))
    const data = new DataTransfer(); data.items.add(new File([blob], 'external.png', { type: 'image/png' }))
    document.querySelector('.excalidraw').focus()
    document.querySelector('canvas.interactive').dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
  })
  await page.waitForFunction(() => window.trial.api.getSceneElements().length === 2)
  const external = await page.evaluate(() => window.trial.api.getSceneElements()[1])
  assert.deepEqual([external.customData.sourceWidth, external.customData.sourceHeight], [96, 64])
  assert.equal(external.customData.name, 'external.png')
  assert.equal(external.customData.muraGenerationResult, undefined)
  console.log('PASS Ordinary external PNG paste still imports its original, ignoring mismatched private clipboard metadata')
  await page.evaluate(() => {
    const api = window.trial.api, c = document.createElement('canvas'); c.width = 960; c.height = 640
    c.getContext('2d').fillRect(0, 0, c.width, c.height)
    api.addFiles([{ id: 'jpeg', dataURL: c.toDataURL('image/jpeg'), mimeType: 'image/jpeg', created: 1 }])
    const image = api.getSceneElements()[0]
    api.updateScene({ elements: window.trial.restoreElements([{ ...image, fileId: 'jpeg' }], null), appState: { selectedElementIds: { [image.id]: true } }, captureUpdate: 'NEVER' })
    window.copied = []; document.querySelector('.excalidraw').focus()
  })
  await page.waitForFunction(() => window.trial.api.getAppState().selectedElementIds.image)
  await page.keyboard.press('Control+c')
  await page.waitForFunction(() => window.copied.length)
  const jpegSize = await page.evaluate(async () => {
    const bitmap = await createImageBitmap(await window.copied[0].getType('image/png'))
    const size = [bitmap.width, bitmap.height]; bitmap.close(); return size
  })
  assert.deepEqual(jpegSize, [960, 640])
  console.log('PASS JPEG copying provides a full-resolution PNG without changing the stored JPEG')
}
run().catch(error => { console.error(error); process.exitCode = 1 }).finally(async () => {
  if (!app) return
  const closed = page.waitForEvent('close')
  await app.evaluate(({ BrowserWindow, dialog }) => { dialog.showMessageBox = async () => ({ response: 1, checkboxChecked: false }); BrowserWindow.getAllWindows()[0].close() })
  await closed; await app.close()
})
