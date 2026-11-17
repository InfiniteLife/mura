// Disposable profile and generated fixtures. No user boards, clipboard or providers.
const assert = require('node:assert/strict')
const { _electron } = require('playwright')
const { mkdtemp, mkdir } = require('node:fs/promises')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
let app, page, temp
const errors = []
const state = () => page.evaluate(() => {
  const s = window.trial.api.getAppState()
  return { grid: s.gridModeEnabled, objects: s.objectsSnapModeEnabled, selection: Object.keys(s.selectedElementIds).filter(id => s.selectedElementIds[id]).sort(), guides: s.snapLines }
})
async function launch() {
  const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE; delete env.ELECTRON_RENDERER_URL
  app = await _electron.launch({ executablePath: require('electron'), args: [process.env.MURA_CHECK_APP_ROOT || join(__dirname, '..'), `--user-data-dir=${join(temp, 'profile')}`, '--verify-board'], env })
  page = await app.firstWindow(); page.setDefaultTimeout(10000)
  page.on('pageerror', e => errors.push(e.message))
  await page.waitForFunction(() => window.trial)
}
async function close() {
  if (!app) return
  const closed = page.waitForEvent('close')
  await app.evaluate(({ BrowserWindow, dialog }) => {
    dialog.showMessageBox = async () => ({ response: 1, checkboxChecked: false })
    BrowserWindow.getAllWindows()[0].close()
  })
  await closed; await app.close(); app = null
}
async function fixture() {
  await page.evaluate(() => {
    const api = window.trial.api, c = document.createElement('canvas'); c.width = 240; c.height = 160
    c.getContext('2d').fillRect(0, 0, c.width, c.height)
    api.addFiles([{ id: 'original', dataURL: c.toDataURL(), mimeType: 'image/png', created: 1 }])
    api.updateScene({ elements: window.trial.restoreElements([
      { id: 'a', x: 120, y: 140 }, { id: 'b', x: 420, y: 220 },
      { id: 'c', x: 700, y: 140, groupIds: ['pair'] }, { id: 'd', x: 700, y: 340, groupIds: ['pair'] },
    ].map(e => ({ type: 'image', width: 160, height: 100, fileId: 'original', status: 'saved', scale: [1, 1], customData: { name: e.id === 'a' ? 'hero.v2.png' : 'No extension' }, ...e })), null),
    appState: { selectedElementIds: {}, selectedGroupIds: {}, editingGroupId: null, scrollX: 0, scrollY: 0, zoom: { value: 1 } }, captureUpdate: 'NEVER' })
    api.history.clear(); document.querySelector('.excalidraw').focus()
  })
  await page.waitForFunction(() => window.trial.api.getSceneElements().length === 4)
}
async function center(id) {
  return page.evaluate(id => {
    const api = window.trial.api, e = api.getSceneElements().find(e => e.id === id), s = api.getAppState()
    return { x: s.offsetLeft + (e.x + e.width / 2 + s.scrollX) * s.zoom.value, y: s.offsetTop + (e.y + e.height / 2 + s.scrollY) * s.zoom.value }
  }, id)
}
async function click(id, modifier) {
  const p = await center(id)
  if (modifier) await page.keyboard.down(modifier)
  await page.mouse.click(p.x, p.y)
  if (modifier) await page.keyboard.up(modifier)
}
async function drag(id, dx, dy, modifier, during) {
  const p = await center(id)
  if (modifier) await page.keyboard.down(modifier)
  await page.mouse.move(p.x, p.y); await page.mouse.down()
  await page.mouse.move(p.x + dx, p.y + dy, { steps: 8 })
  if (during) await during()
  await page.mouse.up()
  if (modifier) await page.keyboard.up(modifier)
}
const geometry = () => page.evaluate(() => window.trial.api.getSceneElements().map(({ id, x, y, width, height, fileId, groupIds }) => ({ id, x, y, width, height, fileId, groupIds })))
async function selectionCheck() {
  await fixture()
  const original = await geometry()
  await click('a'); await click('b', 'Control')
  assert.deepEqual((await state()).selection, ['a', 'b'], 'Ctrl+click adds an image instead of replacing the selection')
  await click('a', 'Control')
  assert.deepEqual((await state()).selection, ['b'], 'Ctrl+click removes an already selected image')
  await click('c', 'Control')
  assert.deepEqual((await state()).selection, ['b', 'c'], 'Ctrl+click picks a single grouped image, without selecting the whole strip')
  await click('d', 'Control')
  assert.deepEqual((await state()).selection, ['b', 'c', 'd'])
  assert.deepEqual(await geometry(), original, 'Clicking never changes images or groups')
  await click('a')
  assert.deepEqual((await state()).selection, ['a'], 'Plain click still replaces selection')
  await click('b', 'Shift')
  assert.deepEqual((await state()).selection, ['a', 'b'], 'Native Shift+click still works')
  await page.getByLabel('Grid mode').selectOption('off')
  await drag('b', 37, 23, 'Control')
  const b = (await geometry()).find(e => e.id === 'b')
  assert.equal(b.x, 420); assert.equal(b.y, 220, 'Native Ctrl+drag is box selection, not image movement')
  await click('a'); await click('b', 'Control'); await drag('b', 37, 23)
  assert.equal((await geometry()).find(e => e.id === 'a').x, 157)
  assert.equal((await geometry()).find(e => e.id === 'b').x, 457, 'The Ctrl-click selection moves together on an ordinary drag')
  await click('a', 'Alt')
  assert.equal((await geometry()).length, 4, 'Alt size picking does not duplicate or toggle multiple selection')
  console.log('PASS Ctrl+click add/remove, grouped images, plain/Shift click and Ctrl+drag; image data unchanged by selection')
}
async function snappingCheck() {
  const grid = page.getByRole('button', { name: 'Grid snap', exact: true }), objects = page.getByRole('button', { name: 'Object snap', exact: true })
  await grid.waitFor(); await objects.waitFor()
  await page.getByLabel('Grid mode').selectOption('fixed')
  await fixture(); await drag('a', 37, 23)
  let a = (await geometry()).find(e => e.id === 'a')
  assert.equal(a.x, 160); assert.equal(a.y, 160, 'Grid snap rounds the drag to grid units')
  await grid.click()
  assert.equal((await state()).grid, false); assert.equal(await grid.getAttribute('aria-pressed'), 'false')
  await fixture(); await drag('a', 37, 23)
  a = (await geometry()).find(e => e.id === 'a')
  assert.equal(a.x, 157); assert.equal(a.y, 163, 'Grid off allows free positioning')
  await grid.click()
  assert.equal(await page.getByLabel('Grid mode').inputValue(), 'fixed', 'Grid toggle restores the chosen spacing mode')
  await grid.click(); await objects.click()
  assert.equal((await state()).objects, true)
  await fixture()
  await drag('b', 17, -77, undefined, async () => {
    await page.waitForFunction(() => window.trial.api.getAppState().snapLines.length > 0)
    const lines = (await state()).guides
    assert.ok(lines.some(l => l.type === 'points' && l.points.some(p => p[0] <= 280)), 'Guides identify an actual reference image, not just the moving item')
    assert.equal((await geometry()).find(e => e.id === 'b').y, 140, 'Object snap aligns matching edges/centers')
    await page.screenshot({ path: join(__dirname, '../.cache/board-controls-guides.png') })
  })
  await page.waitForFunction(() => window.trial.api.getAppState().snapLines.length === 0)
  await objects.click(); await fixture(); await drag('b', 17, -77)
  assert.equal((await geometry()).find(e => e.id === 'b').y, 143, 'Object snap off preserves free placement')
  await grid.click(); await objects.click(); await fixture()
  await drag('b', 17, -77)
  assert.equal((await geometry()).find(e => e.id === 'b').y, 140, 'Object alignment works with grid snapping enabled too')
  await page.locator('.excalidraw').focus()
  await page.keyboard.press('Control+Quote')
  assert.equal((await state()).grid, false); assert.equal((await state()).objects, true, 'Grid shortcut must not silently disable object snapping')
  assert.equal(await grid.getAttribute('aria-pressed'), 'false', 'Keyboard and footer state must agree')
  await page.keyboard.press('Alt+s')
  assert.equal((await state()).objects, false); assert.equal(await objects.getAttribute('aria-pressed'), 'false')
  await page.keyboard.press('Control+Quote'); await page.keyboard.press('Alt+s')
  await page.keyboard.press('Control+Alt+Quote')
  assert.equal((await state()).grid, false); assert.equal((await state()).objects, true, 'Additional modifiers must not bypass the host grid shortcut')
  assert.equal(await grid.getAttribute('aria-pressed'), 'false')
  await page.keyboard.press('Control+Quote')
  await page.evaluate(() => window.trial.api.updateScene({ appState: { openPopup: 'elementStroke' }, captureUpdate: 'NEVER' }))
  await page.locator('.excalidraw').focus(); await page.keyboard.press('Control+Quote')
  assert.equal((await state()).grid, true); assert.equal((await state()).objects, true, 'A popup blocks both host and native shortcut dispatch')
  await page.evaluate(() => window.trial.api.updateScene({ appState: { openPopup: null }, captureUpdate: 'NEVER' }))
  console.log('PASS Grid on/off, last grid mode, object edge/center alignment with guides and both modes together')
  const root = join(temp, 'project'); await mkdir(root)
  await app.evaluate(({ dialog }, root) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [root] }) }, root)
  await page.getByRole('button', { name: 'Save project as...', exact: true }).click()
  await page.getByRole('status').filter({ hasText: /^Saved$/ }).waitFor()
  await page.getByRole('button', { name: 'New board', exact: true }).click()
  await page.getByRole('textbox', { name: 'Name', exact: true }).fill('Other board')
  await page.getByRole('button', { name: 'Apply', exact: true }).click()
  await page.waitForFunction(() => window.trial.api.getSceneElements().length === 0)
  assert.equal((await state()).grid, true); assert.equal((await state()).objects, true)
  await grid.click()
  await close(); await launch()
  assert.equal((await state()).grid, false); assert.equal((await state()).objects, true)
  await page.getByRole('button', { name: 'Grid snap', exact: true }).click()
  assert.equal(await page.getByLabel('Grid mode').inputValue(), 'fixed')
  console.log('PASS Snapping preferences survive switching boards and restart; no project-format migration')
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(720, 600))
  await page.waitForFunction(() => window.innerWidth <= 720)
  for (const label of ['Grid snap', 'Object snap', 'Details']) {
    const button = page.getByRole('button', { name: label, exact: true }), box = await button.boundingBox()
    const viewport = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }))
    assert.ok(box && box.x >= 0 && box.x + box.width <= viewport.width && box.y + box.height <= viewport.height, `${label} stays visible at the minimum window width`)
  }
  await page.screenshot({ path: join(__dirname, '../.cache/board-controls-compact.png') })
  console.log('PASS Footer controls stay inside the minimum-width window')
}
async function renameCheck() {
  await fixture()
  await page.evaluate(() => {
    const api = window.trial.api
    api.updateScene({ appState: { selectedElementIds: { a: true } }, captureUpdate: 'NEVER' })
    api.history.clear()
  })
  const files = await page.evaluate(() => window.trial.api.getFiles())
  const input = page.getByRole('textbox', { name: 'Image name', exact: true })
  await page.keyboard.press('F2'); await input.waitFor()
  assert.deepEqual(await input.evaluate(e => [document.activeElement === e, e.selectionStart, e.selectionEnd]), [true, 0, 7], 'F2 opens Details and selects the basename, leaving .png unselected')
  await page.keyboard.insertText('Portrait'); await page.keyboard.press('Enter')
  await page.waitForFunction(() => window.trial.api.getSceneElements().find(e => e.id === 'a').customData.name === 'Portrait.png')
  await page.keyboard.press('Control+z')
  await page.waitForFunction(() => window.trial.api.getSceneElements().find(e => e.id === 'a').customData.name === 'hero.v2.png')
  await page.keyboard.press('Control+Shift+z')
  await page.waitForFunction(() => window.trial.api.getSceneElements().find(e => e.id === 'a').customData.name === 'Portrait.png')
  await page.keyboard.press('F2'); await input.waitFor(); await input.fill('Discard.png')
  await page.keyboard.press('F2')
  assert.equal(await input.inputValue(), 'Discard.png', 'F2 in the field must not reset the draft')
  await page.keyboard.press('Tab'); await page.keyboard.press('F2')
  assert.equal(await input.inputValue(), 'Discard.png', 'F2 from a rename button preserves the in-progress draft')
  assert.deepEqual(await input.evaluate(e => [document.activeElement === e, e.selectionStart, e.selectionEnd]), [true, 0, 7], 'F2 refocuses the existing rename field')
  await page.keyboard.press('Escape')
  await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === 'Rename image')
  await page.keyboard.press('F2'); await input.waitFor()
  assert.equal(await input.inputValue(), 'Portrait.png', 'F2 can reopen from Details after cancel')
  await page.keyboard.press('Escape')
  await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === 'Rename image')
  await page.evaluate(() => {
    window.trial.api.updateScene({ appState: { selectedElementIds: { b: true } }, captureUpdate: 'NEVER' })
    document.querySelector('.excalidraw').focus()
  })
  await page.getByRole('button', { name: 'Rename image', exact: true }).getByText('No extension', { exact: true }).waitFor()
  await page.keyboard.press('F2'); await input.waitFor()
  assert.deepEqual(await input.evaluate(e => [e.selectionStart, e.selectionEnd]), [0, 12], 'Names without an extension select the whole name')
  await page.keyboard.press('Escape')
  await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === 'Rename image')
  await page.evaluate(() => {
    window.trial.api.updateScene({ appState: { selectedElementIds: { a: true, b: true } }, captureUpdate: 'NEVER' })
    document.querySelector('.excalidraw').focus()
  })
  await page.keyboard.press('F2')
  assert.equal(await input.count(), 0, 'Multiple selected images must not rename an arbitrary image')
  assert.deepEqual(await page.evaluate(() => window.trial.api.getFiles()), files)
  await page.getByRole('button', { name: 'Details', exact: true }).click()
  console.log('PASS F2 focuses image rename, selects only the basename, supports cancel/undo/redo and preserves original files')
}
async function run() {
  temp = await mkdtemp(join(tmpdir(), 'mura-board-controls-'))
  await launch()
  const only = process.argv.find(arg => arg.endsWith('-only'))
  if (!only || only === '--rename-only') await renameCheck()
  if (!only || only === '--selection-only') await selectionCheck()
  if (!only || only === '--snapping-only') await snappingCheck()
  assert.deepEqual(errors, [])
  await close()
}
run().catch(error => { console.error(error); process.exitCode = 1 }).finally(close)
