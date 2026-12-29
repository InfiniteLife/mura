// What differs on a Mac: the window buttons, Cmd and Option, the menu bar and the trackpad.
const assert = require('node:assert/strict')
const { mkdtemp } = require('node:fs/promises')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const { launchBoard } = require('./fixtures/launch-board.cjs')
const { closeWindow } = require('./fixtures/close-window.cjs')
const { hiddenFrameArgs, enableHiddenFrames } = require('./fixtures/hidden-frames.cjs')
let app, page
const selected = () => page.evaluate(() => Object.entries(window.trial.api.getAppState().selectedElementIds).filter(([, on]) => on).map(([id]) => id).sort())
const items = () => page.evaluate(() => window.trial.api.getSceneElements().map(e => e.id))
const zoom = () => page.evaluate(() => window.trial.api.getAppState().zoom.value)
const center = id => page.evaluate(id => {
  const api = window.trial.api, e = api.getSceneElements().find(e => e.id === id), s = api.getAppState()
  return { x: s.offsetLeft + (e.x + e.width / 2 + s.scrollX) * s.zoom.value, y: s.offsetTop + (e.y + e.height / 2 + s.scrollY) * s.zoom.value }
}, id)
async function click(id, key) {
  const { x, y } = await center(id)
  if (key) await page.keyboard.down(key)
  await page.mouse.click(x, y)
  if (key) await page.keyboard.up(key)
}
// Choosing the command with the mouse, or with the arrow keys or VoiceOver. Electron reports the last two like a shortcut without Cmd.
const menu = (label, mouse = true) => app.evaluate(({ Menu, BrowserWindow }, { label, mouse }) => {
  const window = BrowserWindow.getAllWindows()[0]
  const item = Menu.getApplicationMenu().items.flatMap(menu => menu.submenu.items).find(item => item.label === label)
  item.click({ triggeredByAccelerator: !mouse, metaKey: false }, window, window.webContents)
}, { label, mouse })

async function run() {
  assert.equal(process.platform, 'darwin', 'Run this check on a Mac')
  app = await launchBoard(await mkdtemp(join(tmpdir(), 'mura-mac-')), hiddenFrameArgs)
  page = await app.firstWindow(); page.setDefaultTimeout(10000)
  const cdp = await enableHiddenFrames(page)
  await page.waitForFunction(() => window.trial)

  const [size, free] = await app.evaluate(({ BrowserWindow, screen }) => [BrowserWindow.getAllWindows()[0].getBounds(), screen.getPrimaryDisplay().workArea])
  assert.ok(size.width <= free.width && size.height <= free.height, 'The window must fit the screen: ' + JSON.stringify([size, free]))
  const bar = await page.evaluate(() => ({ area: navigator.windowControlsOverlay.getTitlebarAreaRect().toJSON(),
    mark: document.querySelector('.studio-mark').getBoundingClientRect().left }))
  assert.ok(bar.area.x > 50 && bar.mark >= bar.area.x, 'The Mura mark must start after the window buttons: ' + JSON.stringify(bar))
  await page.getByRole('button', { name: 'Project menu' }).click()
  const [button, commands] = await Promise.all(['.project-switcher', '#project-commands'].map(path => page.locator(path).boundingBox()))
  assert.ok(commands.x >= bar.area.x && commands.x <= button.x + 10, 'The project menu must open under its button: ' + JSON.stringify([button, commands]))
  await page.keyboard.press('Escape')
  console.log('PASS The window fits the screen, and its title bar and project menu leave room for the window buttons')

  const labels = await page.evaluate(() => Array.from(document.querySelectorAll('[title]'), e => e.title).concat(document.body.innerText))
  assert.ok(labels.some(text => text.includes('Cmd+V')) && labels.some(text => text.includes('Option+S')))
  assert.deepEqual(labels.filter(text => /\b(Ctrl|Alt)\b/.test(text)), [], 'No Windows key names on a Mac')
  console.log('PASS Shortcuts use the key names of a Mac keyboard')

  await page.evaluate(() => {
    const api = window.trial.api, canvas = document.createElement('canvas'); canvas.width = canvas.height = 120
    canvas.getContext('2d').fillRect(0, 0, 120, 120)
    api.addFiles([{ id: 'file', dataURL: canvas.toDataURL(), mimeType: 'image/png', created: 1 }])
    api.updateScene({ elements: window.trial.restoreElements(['a', 'b', 'c'].map((id, i) => ({ id, type: 'image', x: 320 + i * 160, y: 200, width: 120, height: 120,
      fileId: 'file', status: 'saved', scale: [1, 1], customData: { name: id + '.png', sourceWidth: 120, sourceHeight: 120 } })), null), captureUpdate: 'NEVER' })
    api.history.clear(); document.querySelector('.excalidraw').focus()
  })
  await click('a'); await click('c', 'Meta')
  await page.waitForFunction(() => Object.values(window.trial.api.getAppState().selectedElementIds).filter(Boolean).length === 2)
  assert.deepEqual(await selected(), ['a', 'c'])
  await click('a', 'Meta')
  await page.waitForFunction(() => Object.values(window.trial.api.getAppState().selectedElementIds).filter(Boolean).length === 1)
  assert.deepEqual(await selected(), ['c'], 'Cmd+click must also take an image out of the selection')
  await click('b', 'Control')
  await page.getByRole('menuitem', { name: 'Drawing actions...', exact: true }).waitFor()
  await page.keyboard.press('Escape')
  console.log('PASS Cmd+click picks single images and Ctrl+click opens the right-click menu')

  await page.evaluate(() => { document.querySelector('.excalidraw').focus() })
  await click('b'); await page.keyboard.press('Backspace')
  await page.waitForFunction(() => window.trial.api.getSceneElements().length === 2)
  await menu('Undo'); await page.waitForFunction(() => window.trial.api.getSceneElements().length === 3)
  await menu('Redo', false); await page.waitForFunction(() => window.trial.api.getSceneElements().length === 2)
  await menu('Select All', false)
  await page.waitForFunction(() => Object.values(window.trial.api.getAppState().selectedElementIds).filter(Boolean).length === 2)
  await click('a'); await page.keyboard.press('F2')
  const name = page.getByRole('textbox', { name: 'Image name', exact: true })
  await name.press('Meta+ArrowRight'); await name.pressSequentially(' two'); assert.equal(await name.inputValue(), 'a.png two')
  await menu('Undo')
  await page.waitForFunction(() => !document.activeElement.value.endsWith(' two'))
  assert.deepEqual(await items(), ['a', 'c'], 'Undo in a text field must leave the board alone')
  await page.keyboard.press('Escape')
  console.log('PASS Undo, Redo and Select All in the menu bar work on the board and in text fields')

  const before = await zoom(), { x, y } = await center('a')
  await cdp.send('Input.synthesizePinchGesture', { x, y, scaleFactor: 2, gestureSourceType: 'mouse' })
  await page.waitForFunction(before => window.trial.api.getAppState().zoom.value > before * 1.5, before)
  assert.ok(Math.abs(await zoom() / before - 2) < 0.1, 'A pinch to twice the size must double the zoom, not ' + await zoom() / before)
  console.log('PASS A trackpad pinch zooms by the distance the fingers move')

  // The numbers Chromium reports for fingers and for one notch of a wheel. Both arrive before the board renders again.
  const scroll = (...events) => page.evaluate(async events => {
    const api = window.trial.api, camera = () => { const s = api.getAppState(); return { x: s.scrollX, y: s.scrollY, zoom: s.zoom.value } }
    const canvas = document.querySelector('canvas.interactive'), box = canvas.getBoundingClientRect(), before = camera()
    for (const event of events) canvas.dispatchEvent(new WheelEvent('wheel', { ...event, clientX: box.left + 200, clientY: box.top + 200, bubbles: true, cancelable: true }))
    await new Promise(resolve => setTimeout(resolve, 300))
    const after = camera(); return { x: (after.x - before.x) * before.zoom, y: (after.y - before.y) * before.zoom, zoom: after.zoom / before.zoom }
  }, events)
  const fingers = (x, y) => ({ deltaX: x, deltaY: y, wheelDeltaX: -3 * x, wheelDeltaY: -3 * y })
  const near = (moved, expected, message) => { for (const key in expected) assert.ok(Math.abs(moved[key] - expected[key]) < 1e-3, message + ': ' + JSON.stringify(moved)) }
  near(await scroll(fingers(0, 7), fingers(5, 40), fingers(-25, -7)), { x: 20, y: -40, zoom: 1 }, 'Two fingers must move the board')
  near(await scroll({ deltaY: -4.000244140625, wheelDeltaY: 120 }), { zoom: 1.1 }, 'A slow notch of a mouse wheel must zoom as far as on Windows')
  near(await scroll({ ...fingers(0, -99), metaKey: true }), { zoom: 1.1 ** 0.99 }, 'Cmd and two fingers must zoom')
  console.log('PASS Two fingers move the board, and a mouse wheel zooms it')
}
run().catch(error => { console.error(error); process.exitCode = 1 }).finally(async () => {
  if (!app) return
  await app.evaluate(({ dialog }) => { dialog.showMessageBox = async () => ({ response: 1, checkboxChecked: false }) })
  await closeWindow(app, page)
})
