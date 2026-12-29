// Isolated profile and generated images; never changes the user's clipboard or boards.
const assert = require('node:assert/strict')
const { _electron } = require('playwright')
const { mkdtemp, mkdir, readFile } = require('node:fs/promises')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
let app, page
const errors = []
const scene = () => page.evaluate(() => window.trial.api.getSceneElements())
async function importPngs(specs) {
  const files = []
  for (const [name, width, height] of specs) {
    const dataURL = await page.evaluate(([w, h]) => {
      const c = document.createElement('canvas'); c.width = w; c.height = h; return c.toDataURL()
    }, [width, height])
    files.push({ name, mimeType: 'image/png', buffer: Buffer.from(dataURL.split(',')[1], 'base64') })
  }
  await page.locator('input[type=file][accept*="image/png"]').setInputFiles(files)
  const names = files.map(f => f.name)
  await page.waitForFunction(names => names.every(name => window.trial.api.getSceneElements().some(e => e.customData?.name === name)), names)
  const elements = await scene()
  return names.map(name => elements.find(e => e.customData?.name === name))
}
async function select(ids) {
  await page.evaluate(ids => {
    window.trial.api.updateScene({ appState: { selectedElementIds: Object.fromEntries(ids.map(id => [id, true])), selectedGroupIds: {} } })
    document.querySelector('.excalidraw').focus()
  }, ids)
  await page.waitForFunction(ids => ids.filter(id => id !== 'locked').every(id => window.trial.api.getAppState().selectedElementIds[id]) && (ids.length || Object.keys(window.trial.api.getAppState().selectedElementIds).length === 0), ids)
}
async function center(id) {
  return page.evaluate(id => {
    const api = window.trial.api, e = api.getSceneElements().find(e => e.id === id), s = api.getAppState()
    return { x: s.offsetLeft + (e.x + e.width / 2 + s.scrollX) * s.zoom.value, y: s.offsetTop + (e.y + e.height / 2 + s.scrollY) * s.zoom.value }
  }, id)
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
async function run() {
  const temp = await mkdtemp(join(tmpdir(), 'mura-image-size-')), root = join(temp, 'project')
  await mkdir(root)
  const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE; delete env.ELECTRON_RENDERER_URL
  app = await _electron.launch({ executablePath: require('electron'), args: [process.env.MURA_CHECK_APP_ROOT || join(__dirname, '..'), `--user-data-dir=${join(temp, 'profile')}`, '--verify-board'], env })
  page = await app.firstWindow(); page.setDefaultTimeout(10000)
  page.on('pageerror', e => errors.push(e.message))
  await page.waitForFunction(() => window.trial)
  await page.getByLabel('Grid mode').selectOption('off')
  const autoFit = page.getByRole('button', { name: 'Auto-fit imports', exact: true })
  assert.equal(await autoFit.getAttribute('aria-pressed'), 'false')
  await autoFit.click()
  const [noSample] = await importPngs([['no-sample.png', 64, 32]])
  assert.deepEqual([noSample.width, noSample.height], [64, 32])
  await page.evaluate(() => {
    const api = window.trial.api, c = document.createElement('canvas'); c.width = 800; c.height = 400
    const ctx = c.getContext('2d'); ctx.fillStyle = '#b89c68'; ctx.fillRect(0, 0, c.width, c.height)
    api.addFiles([{ id: 'original', dataURL: c.toDataURL(), mimeType: 'image/png', created: 1 }])
    const image = (id, x, y, width, height, extra = {}) => ({ id, type: 'image', x, y, width, height, fileId: 'original', status: 'saved', scale: [1, 1], customData: { name: `${id}.png`, sourceWidth: 800, sourceHeight: 400 }, ...extra })
    api.updateScene({ elements: window.trial.restoreElements([
      image('reference', 80, 140, 240, 160),
      image('portrait', 400, 140, 160, 320, { boundElements: [{ id: 'bound-arrow', type: 'arrow' }, { id: 'elbow', type: 'arrow' }] }),
      image('wide', 660, 140, 320, 160, { angle: Math.PI / 8, scale: [-1, 1], crop: { x: 0, y: 0, width: 400, height: 200, naturalWidth: 800, naturalHeight: 400 } }),
      image('locked', 700, 400, 80, 80, { locked: true }),
      { id: 'bound-arrow', type: 'arrow', x: 568, y: 300, width: 70, height: 0, points: [[0, 0], [70, 0]], startBinding: { elementId: 'portrait', focus: 0, gap: 8 }, endBinding: null },
      { id: 'elbow', type: 'arrow', x: 568, y: 220, width: 150, height: 160, points: [[0, 0], [70, 0], [70, 160], [150, 160]], elbowed: true, startBinding: { elementId: 'portrait', focus: 0, gap: 8, fixedPoint: [1, 0.25] }, endBinding: null },
    ], null), appState: { scrollX: 0, scrollY: 0, zoom: { value: 0.8 } }, captureUpdate: 'NEVER' })
    api.history.clear()
  })
  const originals = await scene(), files = await page.evaluate(() => window.trial.api.getFiles())
  await select(['portrait']); await page.keyboard.press('Alt+r')
  assert.deepEqual(await scene(), originals, 'No picked size must not change the board')
  await select([])
  const ref = await center('reference')
  await page.keyboard.down('Alt'); await page.mouse.click(ref.x, ref.y); await page.keyboard.up('Alt')
  assert.equal((await scene()).length, originals.length, 'Alt+click must not duplicate the reference')
  await select(['portrait', 'wide', 'locked']); await page.keyboard.press('Alt+r')
  await page.waitForFunction(() => window.trial.api.getSceneElements().find(e => e.id === 'portrait').width === 80)
  const resized = await scene()
  for (const [id, width, height] of [['portrait', 80, 160], ['wide', 240, 120]]) {
    const before = originals.find(e => e.id === id), after = resized.find(e => e.id === id)
    assert.equal(after.width, width); assert.equal(after.height, height)
    assert.equal(after.x + after.width / 2, before.x + before.width / 2)
    assert.equal(after.y + after.height / 2, before.y + before.height / 2)
    for (const key of ['fileId', 'customData', 'angle', 'scale', 'crop']) assert.deepEqual(after[key], before[key])
  }
  assert.deepEqual(resized.find(e => e.id === 'locked'), originals.find(e => e.id === 'locked'))
  assert.deepEqual(await page.evaluate(() => window.trial.api.getFiles()), files)
  console.log('PASS Alt+click picks board units at zoom; Alt+R fits each selected image, preserving centers, crops, rotation, flips and originals')
  assert.notEqual(resized.find(e => e.id === 'bound-arrow').x, originals.find(e => e.id === 'bound-arrow').x, 'Native bound arrows must follow resized images')
  const elbow = resized.find(e => e.id === 'elbow')
  assert.ok(elbow.points.slice(1).every((point, index) => point[0] === elbow.points[index][0] || point[1] === elbow.points[index][1]), 'Elbow arrows must stay orthogonal')
  assert.notEqual(elbow.x, originals.find(e => e.id === 'elbow').x)
  await page.keyboard.press('ControlOrMeta+z')
  await page.waitForFunction(() => window.trial.api.getSceneElements().find(e => e.id === 'portrait').width === 160)
  assert.equal((await scene()).find(e => e.id === 'bound-arrow').x, originals.find(e => e.id === 'bound-arrow').x)
  await select(['portrait'])
  await page.getByRole('button', { name: 'Details', exact: true }).click()
  await page.getByRole('button', { name: 'Rename image', exact: true }).click()
  await page.getByRole('textbox', { name: 'Image name', exact: true }).focus()
  await page.keyboard.press('Alt+r')
  assert.equal((await scene()).find(e => e.id === 'portrait').width, 160, 'Typing in a field must not resize the board selection')
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Details', exact: true }).click()
  await page.locator('.excalidraw').focus()
  await page.keyboard.press('ControlOrMeta+Shift+z')
  await page.waitForFunction(() => window.trial.api.getSceneElements().find(e => e.id === 'portrait').width === 80)
  console.log('PASS Resizing and attached arrows undo/redo together')
  await select(['wide'])
  const drag = await center('wide')
  await page.keyboard.down('Alt'); await page.mouse.move(drag.x, drag.y); await page.mouse.down()
  await page.mouse.move(drag.x + 40, drag.y + 30, { steps: 8 }); await page.mouse.up(); await page.keyboard.up('Alt')
  assert.equal((await scene()).length, originals.length + 1, 'Alt+drag must retain native duplication')
  await page.keyboard.press('ControlOrMeta+z')
  await page.waitForFunction(count => window.trial.api.getSceneElements().length === count, originals.length)
  // The size buffer must survive board switching, but a drag must not replace it.
  await app.evaluate(({ dialog }, root) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [root] }) }, root)
  await page.getByRole('button', { name: 'Save project as...', exact: true }).click()
  await page.getByRole('status').filter({ hasText: /^Saved$/ }).waitFor()
  await page.getByRole('button', { name: 'New board', exact: true }).click()
  await page.getByRole('textbox', { name: 'Name', exact: true }).fill('Other board')
  await page.getByRole('button', { name: 'Apply', exact: true }).click()
  await page.waitForFunction(() => window.trial.api.getSceneElements().length === 0)
  await page.evaluate(({ image, files }) => {
    const api = window.trial.api; api.addFiles(Object.values(files))
    api.updateScene({ elements: window.trial.restoreElements([{ ...image, boundElements: [] }], null), captureUpdate: 'IMMEDIATELY' })
  }, { image: originals.find(e => e.id === 'portrait'), files })
  await select(['portrait']); await page.keyboard.press('Alt+r')
  await page.waitForFunction(() => window.trial.api.getSceneElements()[0].height === 160)
  await page.getByRole('status').filter({ hasText: /^Saved$/ }).waitFor()
  const manifest = JSON.parse(await readFile(join(root, 'project.json'), 'utf8')), board = manifest.boards.find(b => b.name === 'Other board')
  const saved = JSON.parse(await readFile(join(root, 'boards', `${board.id}.json`), 'utf8'))
  assert.equal(saved.elements[0].width, 80); assert.equal(saved.elements[0].height, 160)
  console.log('PASS Alt+drag still duplicates; picked size survives tab switching and resized geometry autosaves')
  const [wide, tall] = await importPngs([['small.png', 32, 16], ['large.png', 400, 800]])
  assert.deepEqual([wide.width, wide.height, tall.width, tall.height], [240, 120, 80, 160])
  assert.deepEqual([tall.customData.sourceWidth, tall.customData.sourceHeight], [400, 800])
  assert.ok(tall.x > wide.x + wide.width, 'Batch placement uses fitted widths')
  await page.locator('.excalidraw').focus(); await page.keyboard.press('ControlOrMeta+z')
  await page.waitForFunction(() => window.trial.api.getSceneElements().length === 1)
  await autoFit.click()
  const [disabled] = await importPngs([['disabled.png', 32, 16]])
  assert.deepEqual([disabled.width, disabled.height], [32, 16])
  console.log('PASS Auto-fit imports uses picked board units for the whole batch in one undo; off or no sample keeps normal sizing')
  // A long status message in a narrow window must not add a row to the bottom bar and shrink the board.
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1280, 800))
  await page.waitForFunction(() => innerWidth === 1280)
  await page.getByRole('status').filter({ hasText: /^Saved$/ }).waitFor()
  const barHeight = () => page.locator('.bottom-bar').evaluate(el => el.clientHeight), quiet = await barHeight(), image = await center('portrait')
  await page.keyboard.down('Alt'); await page.mouse.click(image.x, image.y); await page.keyboard.up('Alt')
  await page.getByRole('status').filter({ hasText: /(Alt|Option)\+R/ }).waitFor()
  assert.equal(await barHeight(), quiet, 'The size message must not resize the board')
  console.log('PASS The bottom bar keeps its height while it shows a long message')
  assert.deepEqual(errors, [])
  await close()
}
run().catch(error => { console.error(error); process.exitCode = 1 }).finally(close)
