// Hidden Electron interaction check, with generated pixels and a disposable project/profile.
const assert = require('node:assert/strict')
const { mkdtemp, mkdir, readdir } = require('node:fs/promises')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const { _electron } = require('playwright')

let app, page
const errors = []
const button = name => page.getByRole('button', { name, exact: true })
const stack = id => page.locator(`[data-stack-id="${id}"]`)
const scene = () => page.evaluate(() => window.trial.api.getSceneElements())
const assets = () => page.evaluate(() => Object.fromEntries(Object.entries(window.trial.api.getFiles()).map(([id, f]) => [id, f.dataURL])))
const camera = () => page.evaluate(() => {
  const { scrollX, scrollY, zoom } = window.trial.api.getAppState()
  return [scrollX, scrollY, zoom.value]
})
const versions = e => e.customData.muraStack.versions
const contents = e => [e.fileId, ...versions(e).map(v => v.fileId)].sort()

async function launch(profile) {
  const env = { ...process.env }
  delete env.ELECTRON_RUN_AS_NODE; delete env.ELECTRON_RENDERER_URL; delete env.MURA_LEGACY_BOARD
  app = await _electron.launch({ executablePath: require('electron'), env,
    args: [process.env.MURA_CHECK_APP_ROOT || join(__dirname, '..'), `--user-data-dir=${profile}`, '--verify-board'] })
  page = await app.firstWindow(); page.setDefaultTimeout(10000)
  page.on('pageerror', e => errors.push(e.message))
  await page.waitForFunction(() => window.trial?.api)
  assert.equal(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().some(w => w.isVisible())), false)
}

async function closeSaved() {
  const closed = page.waitForEvent('close')
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close())
  await closed; await app.close(); app = null
}

async function seed(only) {
  await page.getByLabel('Grid mode').selectOption('off')
  await page.evaluate(only => {
    const api = window.trial.api, canvas = document.createElement('canvas')
    canvas.width = 32; canvas.height = 24
    const ctx = canvas.getContext('2d')
    const defs = [
      ['a', 160, 200, '#dc352c'], ['b', 350, 200, '#22749a'],
      ['c', 600, 200, '#a178a7'], ['d', 790, 200, '#ae8c50'],
      ['loose', 200, 470, '#43844b'], ['extra', 500, 470, '#b6c347'],
    ].filter(([id]) => !only || only.includes(id))
    api.addFiles(defs.map(([id, , , color]) => {
      ctx.fillStyle = color; ctx.fillRect(0, 0, canvas.width, canvas.height)
      return { id: `png-${id}`, mimeType: 'image/png', created: 1, dataURL: canvas.toDataURL() }
    }))
    api.updateScene({ elements: window.trial.restoreElements(defs.map(([id, x, y]) => ({
      id, x, y, type: 'image', fileId: `png-${id}`, status: 'saved', width: 120, height: 90,
      scale: [1, 1], customData: { name: `${id}.png`, sourceWidth: 32, sourceHeight: 24 },
    })), null), appState: { selectedElementIds: {}, scrollX: 0, scrollY: 0, zoom: { value: 1 } }, captureUpdate: 'NEVER' })
    api.history.clear(); document.querySelector('.excalidraw').focus()
  }, only)
  await page.waitForFunction(n => window.trial.api.getSceneElements().length === n, only?.length ?? 6)
}

async function center(id) {
  return page.evaluate(id => {
    const api = window.trial.api, e = api.getSceneElements().find(e => e.id === id), s = api.getAppState()
    return { x: s.offsetLeft + (e.x + e.width / 2 + s.scrollX) * s.zoom.value, y: s.offsetTop + (e.y + e.height / 2 + s.scrollY) * s.zoom.value }
  }, id)
}

async function click(id, add = false) {
  const p = await center(id)
  if (add) await page.keyboard.down('ControlOrMeta')
  try { await page.mouse.click(p.x, p.y) } finally { if (add) await page.keyboard.up('ControlOrMeta') }
}

async function doubleClick(id) {
  const { x, y } = await center(id)
  await page.mouse.dblclick(x, y)
}

async function makeStack(a, b) {
  await click(a); await click(b, true); await button('Make stack').click()
  const files = [`png-${a}`, `png-${b}`]
  await page.waitForFunction(files => window.trial.api.getSceneElements().some(e =>
    files.includes(e.fileId) && e.customData?.muraStack?.versions.length === 1), files)
  const cover = (await scene()).find(e => files.includes(e.fileId) && e.customData?.muraStack)
  assert.deepEqual(contents(cover), files.sort(), 'Each source is represented once, including the active cover')
  return cover
}

async function drop(source, target, ontoTray, fromCorner = false, overlapX = 42) {
  const from = await center(source), to = await center(target), tray = page.locator('.stack-drop-tray')
  const collection = (await scene()).find(e => e.id === target).customData.muraStack.collectionId
  // Leave an exposed corner on the ordinary overlap so it can be grabbed unambiguously.
  await page.mouse.move(from.x + (fromCorner ? 45 : 0), from.y + (fromCorner ? 30 : 0)); await page.mouse.down()
  try {
    await page.mouse.move(to.x + (ontoTray ? 0 : overlapX), to.y + (ontoTray ? 0 : 25), { steps: 12 })
    await tray.waitFor()
    if (ontoTray) {
      const box = await tray.boundingBox()
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 4 })
    }
  } finally { await page.mouse.up() }
  if (ontoTray) await page.waitForFunction(ids => window.trial.api.getSceneElements().filter(e => ids.includes(e.id)).length === 1, [source, target])
  await tray.waitFor({ state: 'hidden' })
  return (await scene()).find(e => collection ? e.customData?.muraStack?.collectionId === collection : e.id === target)
}

async function checkPeek(id, originals) {
  await click(id)
  const before = (await scene()).find(e => e.id === id), view = await camera(), p = await center(id)
  await page.mouse.move(p.x, p.y)
  const peek = page.locator('.stack-peek img')
  await page.keyboard.down('Alt')
  try {
    await page.mouse.wheel(0, 120); await peek.waitFor()
    const first = await peek.getAttribute('src')
    assert.ok(versions(before).some(v => originals[v.fileId] === first), 'Peek displays an archived original')
    await page.mouse.wheel(0, 120)
    await page.waitForFunction(first => {
      const img = document.querySelector('.stack-peek img')
      return img && img.getAttribute('src') !== first
    }, first)
  } finally { await page.keyboard.up('Alt') }
  await peek.waitFor({ state: 'hidden' })
  assert.deepEqual(await camera(), view, 'Peek does not zoom or pan the board')
  assert.deepEqual((await scene()).find(e => e.id === id), before, 'Peek never edits the saved stack or promotes a cover')
}

async function saveAs(root) {
  await mkdir(root)
  await app.evaluate(({ dialog }, root) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [root] }) }, root)
  await button('Save project as...').click(); await page.getByRole('status').filter({ hasText: /^Saved$/ }).waitFor()
}

async function checkEmptyAndSingle() {
  const temp = await mkdtemp(join(tmpdir(), 'mura-empty-stacks-')), profile = join(temp, 'profile'), root = join(temp, 'project')
  await launch(profile); await seed(['a', 'loose'])
  const originals = await assets()
  await page.evaluate(() => window.trial.api.updateScene({ appState: { scrollX: 40, scrollY: 35, zoom: { value: 1.25 } }, captureUpdate: 'NEVER' }))
  const viewCenter = await page.evaluate(() => {
    const s = window.trial.api.getAppState()
    return { x: s.offsetLeft + s.width/2, y: s.offsetTop + s.height/2 }
  })
  await button('New stack').click()
  await page.locator('.stack-frame').waitFor()
  const empty = (await scene()).find(e => e.type === 'rectangle' && e.customData?.muraStack)
  assert.ok(empty, 'New stack creates a real, empty board object')
  assert.deepEqual(versions(empty), []); assert.ok(!empty.fileId)
  const pos = await center(empty.id)
  assert.ok(Math.hypot(pos.x-viewCenter.x, pos.y-viewCenter.y) < 2, 'New stack appears at the center of the current panned and zoomed view')
  assert.equal(await stack(empty.id).locator('.stack-count').innerText(), '0')
  await doubleClick(empty.id)
  assert.equal(await page.locator('.stack-versions, .excalidraw-textEditorContainer textarea').count(), 0)
  await button('Remove empty stack').click(); await stack(empty.id).waitFor({ state: 'detached' })
  await page.keyboard.press('ControlOrMeta+z'); await stack(empty.id).locator('.stack-frame').waitFor()

  // Beside the editor's properties panel, the whole button must stay visible and clickable.
  const home = await camera(), look = async (...view) => {
    await page.evaluate(([scrollX, scrollY, value]) =>
      window.trial.api.updateScene({ appState: { scrollX, scrollY, zoom: { value } }, captureUpdate: 'NEVER' }), view)
    await page.waitForFunction(x => window.trial.api.getAppState().scrollX === x, view[0])
  }
  await look(-20, 40, 1); await click('a')
  const action = await button('Make stack').boundingBox(), panel = await page.locator('.App-menu__left').boundingBox()
  assert.ok(action.x >= panel.x + panel.width, 'The properties panel does not cover the stack actions')
  await button('Make stack').click(); await look(...home)
  await stack('a').locator('.stack-frame').waitFor()
  const single = (await scene()).find(e => e.id === 'a')
  assert.equal(single.fileId, 'png-a'); assert.deepEqual(versions(single), [])
  assert.equal(await stack('a').locator('.stack-count').innerText(), '1')
  await doubleClick('a')
  assert.equal(await page.evaluate(() => window.trial.api.getAppState().croppingElementId), null)
  assert.equal(await button('Make stack').count(), 0, 'An existing singleton cannot be stacked inside another stack')
  await button('Unstack').click()
  await stack('a').waitFor({ state: 'detached' })
  const plain = (await scene()).find(e => e.id === 'a')
  assert.equal(plain.fileId, 'png-a'); assert.ok(!plain.customData?.muraStack)
  await page.keyboard.press('ControlOrMeta+z')
  await stack('a').locator('.stack-frame').waitFor()
  assert.equal(await stack('a').locator('.stack-count').innerText(), '1')
  const singlePos = await center('a')
  await page.mouse.move(singlePos.x, singlePos.y); await page.mouse.down()
  try {
    await page.mouse.move(pos.x, pos.y, { steps: 12 })
    const moving = (await scene()).find(e => e.id === 'a')
    assert.ok(Math.abs(moving.x - single.x) > 10, 'The singleton was actually dragged over the empty card')
    assert.equal(await page.locator('.stack-drop-tray:visible').count(), 0, 'Dragging an existing singleton cannot offer a nested-stack drop')
    await page.mouse.move(singlePos.x, singlePos.y, { steps: 12 })
  } finally { await page.mouse.up() }
  console.log('PASS New stack centers in the current view; one image becomes a one-count stack and supports Unstack/undo')

  await saveAs(root); await closeSaved(); await launch(profile)
  await stack(empty.id).locator('.stack-frame').waitFor()
  assert.equal(await stack(empty.id).locator('.stack-count').innerText(), '0')
  assert.equal(await stack('a').locator('.stack-count').innerText(), '1')
  const reopened = await scene()
  assert.equal(reopened.length, 3)
  assert.deepEqual(versions(reopened.find(e => e.id === empty.id)), [])
  assert.deepEqual(contents(reopened.find(e => e.id === 'a')), ['png-a'])
  assert.deepEqual(await assets(), originals, 'Only the real source images reopen, byte-for-byte')
  assert.equal((await readdir(join(root, 'assets'))).length, Object.keys(originals).length, 'No placeholder asset is written to disk')

  // Aim near the right edge, so the loose item can be picked up again even if the card is above it.
  const [, , zoom] = await camera()
  const stillEmpty = await drop('loose', empty.id, false, false, empty.width*zoom/2 - 10)
  assert.equal(stillEmpty.type, 'rectangle'); assert.deepEqual(versions(stillEmpty), [])
  const loose = (await scene()).find(e => e.id === 'loose')
  assert.ok(loose?.fileId === 'png-loose' && loose.x < empty.x + empty.width && empty.x < loose.x + loose.width &&
    loose.y < empty.y + empty.height && empty.y < loose.y + loose.height, 'Ordinary cover drop leaves an overlapping, independent image')
  const filled = await drop('loose', empty.id, true, true)
  assert.equal(filled.id, 'loose', 'The first image retains its element identity when it becomes the cover')
  assert.equal(filled.customData.muraStack.collectionId, empty.customData.muraStack.collectionId)
  assert.equal(filled.type, 'image'); assert.deepEqual(contents(filled), ['png-loose'])
  assert.equal(await stack(filled.id).locator('.stack-count').innerText(), '1')
  assert.equal((await scene()).length, 2)
  console.log('PASS Empty and one-image stacks survive restart without fake assets; only the explicit tray drop fills the empty stack')
  assert.deepEqual(errors, [])
}

async function run() {
  const temp = await mkdtemp(join(tmpdir(), 'mura-stacks-')), profile = join(temp, 'profile'), root = join(temp, 'project')
  await launch(profile); await seed()
  const originals = await assets(), first = await makeStack('a', 'b'), second = await makeStack('c', 'd')
  assert.equal((await scene()).length, 4)
  const coverPoint = await center(first.id)
  await page.mouse.click(coverPoint.x, coverPoint.y, { button: 'right' })
  const menu = page.getByRole('menu', { name: 'Image actions' })
  await menu.getByRole('menuitem', { name: 'Duplicate selection', exact: true }).click()
  await page.waitForFunction(() => window.trial.api.getSceneElements().length === 5)
  const copies = (await scene()).filter(e => e.fileId === first.fileId)
  assert.equal(copies.length, 2)
  assert.ok(!copies.find(e => e.id !== first.id).customData?.muraStack, 'Only the visible cover is duplicated')
  assert.deepEqual(versions(copies.find(e => e.id === first.id)), versions(first))
  await page.keyboard.press('ControlOrMeta+z')
  await page.waitForFunction(() => window.trial.api.getSceneElements().length === 4)
  const panel = id => stack(id).locator('.stack-versions')
  assert.equal(await page.locator('.stack-versions:visible, .stack-drop-tray:visible').count(), 0)
  const p = await center(first.id); await page.mouse.move(p.x, p.y)
  await page.waitForTimeout(600) // Exercise a sustained hover, not just the first hover frame.
  assert.equal(await page.locator('.stack-versions:visible, .stack-drop-tray:visible').count(), 0, 'Hover alone never opens stack controls')
  await doubleClick(first.id); await panel(first.id).waitFor()
  assert.equal(await panel(second.id).count(), 0, 'Only the double-clicked stack expands')
  assert.equal(await page.evaluate(() => window.trial.api.getAppState().croppingElementId), null)
  await doubleClick(first.id); await panel(first.id).waitFor({ state: 'hidden' })
  await click(first.id); await button('Expand').click(); await panel(first.id).waitFor()
  await panel(first.id).getByRole('button', { name: 'Add note' }).click()
  const note = panel(first.id).getByRole('textbox', { name: 'Version note' })
  await note.fill('Approved lighting'); await note.press('Enter')
  await panel(first.id).getByRole('button', { name: 'Approved lighting' }).waitFor()
  const noted = (await scene()).find(e => e.id === first.id)
  assert.equal(versions(noted)[0].customData.muraVersionNote, 'Approved lighting')
  await button('Collapse').click(); await panel(first.id).waitFor({ state: 'hidden' })
  await click(first.id); await click(second.id, true); await button('Expand 2 stacks').click()
  await panel(first.id).waitFor(); await panel(second.id).waitFor()
  await button('Collapse 2 stacks').click()
  await panel(first.id).waitFor({ state: 'hidden' }); await panel(second.id).waitFor({ state: 'hidden' })
  console.log('PASS Make stack, quiet hover, explicit single and multi-stack expansion/collapse')

  const overlap = await drop('loose', first.id, false)
  assert.equal(overlap.fileId, first.fileId, 'An ordinary overlap does not replace the cover')
  assert.deepEqual(versions(overlap), versions(noted), 'A cover drop does not archive the loose image')
  const loose = (await scene()).find(e => e.id === 'loose')
  assert.ok(loose && Math.abs(loose.x - first.x) < first.width && Math.abs(loose.y - first.y) < first.height, 'Dragged image remains an independent, overlapping board item')
  await doubleClick('loose')
  await page.waitForFunction(() => window.trial.api.getAppState().croppingElementId === 'loose')
  assert.equal(await panel(first.id).count(), 0, 'A loose image over a stack keeps its normal double-click')
  await page.keyboard.press('Escape')
  const added = await drop('loose', first.id, true, true)
  assert.equal(added.fileId, first.fileId)
  assert.deepEqual(contents(added), ['png-a', 'png-b', 'png-loose'])
  const archived = await drop('extra', first.id, true)
  assert.equal(archived.fileId, first.fileId, 'Tray drop leaves the cover alone')
  assert.deepEqual(contents(archived), ['png-a', 'png-b', 'png-extra', 'png-loose'])
  assert.deepEqual([archived.x, archived.y], [first.x, first.y], 'Dropping images does not move the stack')
  assert.equal((await scene()).length, 2)
  console.log('PASS Dropping on the cover leaves a loose overlapping image; only the temporary tray archives it')
  await checkPeek(first.id, originals)
  console.log('PASS Alt+wheel browses originals temporarily, without changing the board or zoom')

  await saveAs(root)
  await closeSaved(); await launch(profile)
  await page.waitForFunction(id => window.trial.api.getSceneElements().some(e => e.id === id && e.customData?.muraStack), first.id)
  const reopened = (await scene()).find(e => e.id === first.id)
  assert.equal(reopened.fileId, archived.fileId)
  assert.deepEqual(versions(reopened), versions(archived), 'Every archived version round-trips in order')
  assert.deepEqual(await assets(), originals, 'Every archived image file survives restart byte-for-byte')
  await click(first.id); await button('Expand').click()
  await panel(first.id).getByRole('button', { name: /^Use as cover: extra\.png/ }).click()
  await page.waitForFunction(id => window.trial.api.getSceneElements().find(e => e.id === id)?.fileId === 'png-extra', first.id)
  assert.deepEqual(contents((await scene()).find(e => e.id === first.id)), contents(reopened))
  console.log('PASS Saved stacks reopen with every original intact; an archived version can become the cover')
  await button('Unstack').click()
  await page.waitForFunction(() => window.trial.api.getSceneElements().length === 5)
  assert.deepEqual((await scene()).filter(e => e.id !== second.id).map(e => e.fileId).sort(), contents(reopened))
  assert.ok((await scene()).some(e => e.customData?.muraVersionNote === 'Approved lighting'), 'The version keeps its note after unstacking')
  await page.keyboard.press('ControlOrMeta+z')
  await page.waitForFunction(() => window.trial.api.getSceneElements().length === 2)
  const restored = (await scene()).find(e => e.id === first.id)
  assert.equal(restored.fileId, 'png-extra'); assert.deepEqual(contents(restored), contents(reopened))
  await page.keyboard.press('ControlOrMeta+Shift+z')
  await page.waitForFunction(() => window.trial.api.getSceneElements().length === 5)
  console.log('PASS Version note survives save/reopen; Unstack, undo and redo preserve all images')
  assert.deepEqual(errors, [])
}

async function main() {
  await checkEmptyAndSingle()
  if (!process.argv.includes('--empty-single')) { await closeSaved(); await run() }
}

main().catch(async error => {
  console.error(error); process.exitCode = 1
  if (page && !page.isClosed()) {
    console.error('Stack controls:', await page.locator('.stack-overlay').ariaSnapshot({ timeout: 1500 }).catch(() => '(none)'))
    console.error('Selection:', await page.evaluate(() => window.trial.api.getAppState().selectedElementIds).catch(() => '(unavailable)'))
  }
}).finally(async () => {
  if (app) await app.evaluate(({ app }) => app.exit()).catch(() => {})
})
