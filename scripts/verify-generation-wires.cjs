const assert = require('node:assert/strict')

async function verifyLiveDragging(page, ids) {
  const samples = []
  for (const [label, id, end, grabX, grabY] of [
    ['image input', ids.imageId, 'start', .5, .5],
    ['note input', ids.noteId, 'start', .5, .8],
    ['generator', ids.generatorId, 'end', .65, .8],
    ['generator again', ids.generatorId, 'end', .65, .8],
  ]) {
    const origin = await page.evaluate(({ id, grabX, grabY }) => {
      const api = window.trial.api, state = api.getAppState(), item = api.getSceneElements().find(e => e.id === id)
      window.wireDragElements = api.getSceneElements()
      return { x: item.x, y: item.y, clientX: state.offsetLeft + (item.x + item.width * grabX + state.scrollX) * state.zoom.value,
        clientY: state.offsetTop + (item.y + item.height * grabY + state.scrollY) * state.zoom.value }
    }, { id, grabX, grabY })
    await page.mouse.move(origin.clientX, origin.clientY); await page.mouse.down()
    try {
      for (let step = 1; step <= 3; step++) {
        await page.mouse.move(origin.clientX - step * 24, origin.clientY + step * 14, { steps: 4 })
        await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
        samples.push(...await page.evaluate(({ id, end, label, step, origin }) => {
          const api = window.trial.api, elements = api.getSceneElements(), item = elements.find(e => e.id === id)
          const offset = item.height / 2 * (end === 'start' ? 1 : -1), angle = item.angle || 0
          const incoming = elements.filter(e => e.customData?.muraLink === 'generation' && e.endBinding?.elementId === id)
          return elements.filter(e => e.customData?.muraLink === 'generation' && e[end === 'start' ? 'startBinding' : 'endBinding']?.elementId === id).map(link => {
            const span = Math.min(Math.max(0, item.width - Math.min(item.width, item.height)), (incoming.length - 1) * 32)
            const across = end === 'end' && incoming.length > 1 ? (incoming.findIndex(e => e.id === link.id) / (incoming.length - 1) - .5) * span : 0
            const expected = { x: item.x + item.width / 2 + Math.cos(angle) * across - Math.sin(angle) * offset,
              y: item.y + item.height / 2 + Math.sin(angle) * across + Math.cos(angle) * offset }
            const path = document.querySelector(`[data-generation-wire="${link.id}"]`), actual = path.getPointAtLength(end === 'start' ? 0 : path.getTotalLength())
            return { label, step, moved: Math.hypot(item.x - origin.x, item.y - origin.y), sameArray: window.wireDragElements === elements,
              expected, actual: { x: actual.x, y: actual.y }, error: Math.hypot(actual.x - expected.x, actual.y - expected.y) }
          })
        }, { id, end, label, step, origin }))
      }
    } finally { await page.mouse.up() }
  }
  console.log('Live wire drag samples:', JSON.stringify(samples))
  assert.equal(samples.length, 18, 'Sample both inputs and every incoming generator wire before mouse-up')
  assert.ok(samples.every(s => s.moved > 5), 'The pointer must actually move each native item')
  assert.ok(samples.every(s => s.error < .5), 'Every wire endpoint must track its live port while the mouse is still held')
}

module.exports = async function verifyWires(page, { noteId, imageId, generatorId }) {
  const links = () => page.evaluate(() => window.trial.api.getSceneElements().filter(e => e.customData?.muraLink === 'generation'))
  let wires = await links()
  assert.ok(wires.every(e => e.locked && e.opacity === 0), 'Generation records must not remain editable canvas arrows')
  await verifyLiveDragging(page, { noteId, imageId, generatorId })
  wires = await links()
  const id = wires.find(e => e.startBinding.elementId === imageId).id
  const path = () => page.locator(`[data-generation-wire="${id}"]`)
  const midpoint = () => path().evaluate(path => {
    const p = path.getPointAtLength(path.getTotalLength() / 2).matrixTransform(path.getScreenCTM()); return { x: p.x, y: p.y }
  })
  const hover = async () => { const p = await midpoint(); await page.mouse.move(p.x, p.y); await page.getByRole('button', { name: 'Reconnect target', exact: true }).waitFor() }
  const drag = async (label, point, cancel = false) => {
    await hover()
    const box = await page.getByRole('button', { name: label, exact: true }).boundingBox()
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2); await page.mouse.down()
    await page.mouse.move(point.x, point.y, { steps: 8 })
    if (cancel) await page.keyboard.press('Escape')
    await page.mouse.up()
  }
  const undo = async () => { await page.locator('.excalidraw').focus(); await page.keyboard.press('Control+z'); await path().waitFor() }
  await hover()
  const versionBeforeClick = (await links()).find(e => e.id === id).version
  await page.getByRole('button', { name: 'Reconnect target', exact: true }).click()
  assert.equal((await links()).find(e => e.id === id).version, versionBeforeClick, 'Clicking a port without reconnecting must not create an edit')
  await page.locator('.excalidraw').focus(); await page.keyboard.press('Control+a')
  assert.equal(await page.evaluate(() => {
    const api = window.trial.api; return api.getSceneElements().some(e => e.customData?.muraLink === 'generation' && api.getAppState().selectedElementIds[e.id])
  }), false, 'Select all must exclude wires')
  await page.evaluate(() => window.trial.api.updateScene({ appState: { selectedElementIds: {}, selectedGroupIds: {} } }))
  let p = await midpoint()
  await page.mouse.move(p.x, p.y); await page.mouse.down(); await page.mouse.move(p.x + 45, p.y + 25, { steps: 8 }); await page.mouse.up()
  assert.deepEqual((await links()).map(e => [e.id, e.startBinding, e.endBinding]), wires.map(e => [e.id, e.startBinding, e.endBinding]), 'Dragging a wire body must not alter a connection')
  p = await midpoint()
  const beforePan = await page.evaluate(() => window.trial.api.getAppState().scrollX)
  await page.mouse.move(p.x, p.y); await page.mouse.down({ button: 'middle' }); await page.mouse.move(p.x + 45, p.y, { steps: 8 }); await page.mouse.up({ button: 'middle' })
  assert.notEqual(await page.evaluate(() => window.trial.api.getAppState().scrollX), beforePan, 'Wires must not block board panning')
  const canvas = await page.locator('.board-canvas').boundingBox(), empty = { x: canvas.x + canvas.width - 65, y: canvas.y + canvas.height - 95 }
  const ends = await page.locator('[data-generation-wire]').evaluateAll(paths => paths.map(path => {
    const point = path.getPointAtLength(path.getTotalLength()).matrixTransform(path.getScreenCTM())
    return { id: path.dataset.generationWire, x: point.x, y: point.y }
  }))
  assert.ok(Math.hypot(ends[0].x - ends[1].x, ends[0].y - ends[1].y) > 20, 'Multiple incoming links need separate ports')
  for (const end of ends) {
    await page.mouse.move(empty.x, empty.y)
    await page.mouse.move(end.x, end.y)
    await page.waitForFunction(end => {
      const box = document.querySelector('button[aria-label="Reconnect target"]')?.getBoundingClientRect()
      return box && Math.hypot(box.x + box.width / 2 - end.x, box.y + box.height / 2 - end.y) < 1
    }, end)
  }
  await page.screenshot({ path: require('node:path').join(__dirname, '../output/playwright/generation/wire-input-ports.png') })
  // Drag the second port directly, without having to find its wire body first.
  await page.mouse.down(); await page.mouse.move(empty.x, empty.y, { steps: 8 }); await page.mouse.up()
  assert.equal((await links()).some(e => e.id === ends[1].id), false)
  assert.equal((await links()).some(e => e.id === ends[0].id), true)
  await undo()
  await drag('Reconnect target', empty, true)
  assert.equal((await links()).length, 2, 'Escape must preserve the original connection')
  await drag('Reconnect target', empty)
  await path().waitFor({ state: 'hidden' })
  assert.equal((await links()).length, 1, 'Dropping a disconnected endpoint must remove the wire')
  await undo()
  await page.evaluate(generatorId => {
    const api = window.trial.api, node = api.getSceneElements().find(e => e.id === generatorId)
    // Keep the new wire's midpoint clear of the pill even with a short margin note.
    const y = Math.max(...api.getSceneElements().map(e => e.y + e.height)) + 160
    api.updateScene({ elements: [...api.getSceneElements(), ...window.trial.restoreElements([{ ...node, id: 'wire-test-node', x: node.x + 470, y, version: 1, boundElements: [] }], null)] })
  }, generatorId)
  await page.getByRole('button', { name: 'Fit board', exact: true }).click()
  const node = await page.locator('[data-generator-id="wire-test-node"]').boundingBox()
  await drag('Reconnect target', { x: node.x + node.width / 2, y: node.y + 5 })
  assert.equal((await links()).find(e => e.id === id).endBinding.elementId, 'wire-test-node')
  await drag('Reconnect source', empty)
  await path().waitFor({ state: 'hidden' }); assert.equal((await links()).length, 1)
  await undo()
  await hover(); p = await midpoint(); await page.mouse.click(p.x, p.y, { button: 'right' })
  await page.getByRole('menuitem', { name: 'Disconnect', exact: true }).click()
  await path().waitFor({ state: 'hidden' }); assert.equal((await links()).length, 1)
  await undo()
  const itemsBeforeShortcut = await page.evaluate(() => window.trial.api.getSceneElements().filter(e => e.customData?.muraLink !== 'generation').map(e => e.id))
  p = await midpoint()
  await page.keyboard.down('Alt')
  try { await page.mouse.click(p.x, p.y, { button: 'left' }) }
  finally { await page.keyboard.up('Alt') }
  await path().waitFor({ state: 'hidden' })
  assert.equal((await links()).length, 1, 'Alt+left-click removes only the clicked connection')
  assert.equal(await page.getByRole('menu', { name: 'Generation connection', exact: true }).count(), 0, 'The shortcut must not open a context menu')
  assert.deepEqual(await page.evaluate(() => window.trial.api.getSceneElements().filter(e => e.customData?.muraLink !== 'generation').map(e => e.id)), itemsBeforeShortcut, 'Removing a wire must not delete or Alt-duplicate its nodes')
  assert.equal(await page.evaluate(id => window.trial.api.getSceneElements().some(e => e.boundElements?.some(b => b.id === id)), id), false, 'The removed link must be detached from both items')
  await page.keyboard.press('Control+z')
  await path().waitFor()
  assert.equal((await links()).length, 2, 'Ctrl+Z immediately restores a shortcut-removed connection')
  await hover()
  await page.getByRole('button', { name: 'Reconnect target', exact: true }).click({ modifiers: ['Alt'] })
  await path().waitFor({ state: 'hidden' })
  await undo()
  // A legacy link is protected on adoption, without changing its identity or bindings.
  await page.evaluate(id => {
    const api = window.trial.api
    api.updateScene({ elements: api.getSceneElements().map(e => e.id === id ? { ...e, locked: false, opacity: 100, version: e.version + 1 } : e) })
  }, id)
  await page.waitForFunction(id => { const e = window.trial.api.getSceneElements().find(e => e.id === id); return e.locked && e.opacity === 0 }, id)
  await page.evaluate(noteId => window.trial.api.updateScene({ appState: { selectedElementIds: { [noteId]: true }, selectedGroupIds: {} } }), noteId)
  const port = await page.getByRole('button', { name: 'Drag generation connection', exact: true }).boundingBox()
  await page.mouse.move(port.x + port.width / 2, port.y + port.height / 2); await page.mouse.down(); await page.mouse.move(empty.x, empty.y, { steps: 8 }); await page.mouse.up()
  assert.equal((await links()).length, 2, 'An unfinished new connection must leave nothing behind')
  assert.equal(await page.locator('.generation-wire path').getAttribute('d'), '')
  await page.mouse.move(port.x + port.width / 2, port.y + port.height / 2); await page.mouse.down(); await page.mouse.move(empty.x, empty.y, { steps: 8 })
  await page.keyboard.press('Escape'); await page.mouse.up()
  assert.equal(await page.locator('.generation-wire path').getAttribute('d'), '', 'Escape must clear a new wire preview')
  const previousPath = await path().getAttribute('d')
  await page.evaluate(imageId => {
    const api = window.trial.api
    api.updateScene({ elements: api.getSceneElements().map(e => e.id === imageId ? { ...e, x: e.x + 80, version: e.version + 1 } : e) })
  }, imageId)
  await page.waitForFunction(({ id, previousPath }) => document.querySelector(`[data-generation-wire="${id}"]`).getAttribute('d') !== previousPath, { id, previousPath })
  await page.evaluate(imageId => window.trial.api.updateScene({ appState: { selectedElementIds: { [imageId]: true }, selectedGroupIds: {} } }), imageId)
  await page.locator('.excalidraw').focus(); await page.keyboard.press('Delete')
  await path().waitFor({ state: 'hidden' })
  await undo()
  assert.equal((await links()).length, 2, 'Undoing an item deletion must restore its wire')
  await page.evaluate(id => {
    const api = window.trial.api, wire = api.getSceneElements().find(e => e.id === id)
    api.updateScene({ elements: [...api.getSceneElements(), ...window.trial.restoreElements([{ ...wire, id: 'ordinary-wire-test', x: -400, y: 500, width: 200, height: 0, points: [[0, 0], [200, 0]], startBinding: null, endBinding: null, customData: null, opacity: 100, locked: false }], null)] })
  }, id)
  await page.locator('.excalidraw').focus(); await page.keyboard.press('Control+a')
  assert.equal(await page.evaluate(() => window.trial.api.getAppState().selectedElementIds['ordinary-wire-test']), true, 'Ordinary arrows must remain selectable')
  assert.equal(await page.evaluate(() => window.trial.api.getSceneElements().find(e => e.id === 'ordinary-wire-test').locked), false)
  await page.evaluate(() => window.trial.api.updateScene({ appState: { selectedElementIds: {}, selectedGroupIds: {} } }))
  await page.getByRole('button', { name: 'Fit board', exact: true }).click(); await hover()
  console.log('PASS Wires resist body movement/selection, follow ports, preserve panning, reconnect, disappear on blank drops, cancel, undo and disconnect via context menu or Alt+left-click')
}
