const assert = require('node:assert/strict')
const { join } = require('node:path')

module.exports = async function verifyImageMenu(page, imageId, output) {
  const button = name => page.getByRole('button', { name, exact: true })
  const port = button('Drag generation connection')
  const menu = page.getByRole('menu', { name: 'Create connected node' })
  const scene = () => page.evaluate(() => window.trial.api.getSceneElements())
  const before = (await scene()).map(e => e.id)
  async function select() {
    await page.evaluate(id => window.trial.api.updateScene({ appState: { selectedElementIds: { [id]: true }, selectedGroupIds: {} } }), imageId)
    await button('Fit board').click()
    await port.waitFor()
  }
  async function drop(cancel = false, handle = port) {
    const from = await handle.boundingBox(), board = await page.locator('.board-canvas').boundingBox()
    const x = Math.floor(board.x + board.width - 45), y = Math.floor(board.y + board.height - 85)
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2)
    await page.mouse.down(); await page.mouse.move(x, y, { steps: 8 })
    if (cancel) await page.keyboard.press('Escape')
    await page.mouse.up()
    return page.evaluate(({ x, y }) => {
      const s = window.trial.api.getAppState()
      return { x: (x - s.offsetLeft) / s.zoom.value - s.scrollX, y: (y - s.offsetTop) / s.zoom.value - s.scrollY }
    }, { x, y })
  }
  await select()
  await port.click()
  assert.equal(await menu.count(), 0)
  await drop(true)
  assert.equal(await menu.count(), 0)
  await drop()
  await menu.waitFor()
  assert.deepEqual(await menu.getByRole('menuitem').allTextContents(), ['Codex', 'ComfyUI'])
  await page.keyboard.press('Escape')
  await menu.waitFor({ state: 'hidden' })
  assert.deepEqual((await scene()).map(e => e.id), before)
  assert.equal(await page.locator('.generation-wire path').getAttribute('d'), '')

  await drop(); await menu.waitFor()
  await page.locator('.item-details').getByRole('button', { name: /close/i }).click()
  await menu.waitFor({ state: 'hidden' })
  assert.deepEqual((await scene()).map(e => e.id), before)
  const at = await drop()
  await menu.waitFor()
  await page.keyboard.press('ArrowDown'); await page.keyboard.press('Enter')
  const added = (await scene()).filter(e => !before.includes(e.id))
  assert.equal(added.length, 2)
  const [node, wire] = added
  assert.equal(node.customData.muraGenerator.provider, 'comfyui')
  assert.ok(Math.hypot(node.x + node.width / 2 - at.x, node.y - at.y) < 1)
  assert.equal(wire.startBinding.elementId, imageId)
  assert.equal(wire.endBinding.elementId, node.id)
  await page.getByLabel('Provider', { exact: true }).waitFor()
  await page.waitForFunction(id => {
    const pill = document.querySelector(`[data-generator-id="${id}"]`).getBoundingClientRect()
    return pill.right <= document.querySelector('.board-canvas').getBoundingClientRect().right
  }, node.id)
  await page.keyboard.press('Control+z')
  assert.deepEqual((await scene()).map(e => e.id), before, 'One undo must remove the node and its wire')
  assert.ok(!(await scene()).find(e => e.id === imageId).boundElements?.some(b => b.id === wire.id))

  await button('Settings').click()
  await page.getByRole('checkbox', { name: 'Tripo', exact: true }).click()
  await page.locator('input[aria-label="Tripo"]:checked').waitFor()
  await button('Done').click()
  await select(); await drop(); await menu.waitFor()
  await page.screenshot({ path: join(output, 'image-connection-menu.png') })
  const labels = await menu.getByRole('menuitem').allTextContents()
  assert.ok(labels.includes('Tripo (API)') && labels.includes('Upscale image'))
  assert.ok(!labels.includes('Text to mesh') && !labels.includes('Edit turnaround views'))
  await menu.getByRole('menuitem', { name: 'Image to mesh', exact: true }).click()
  const step = (await scene()).find(e => e.customData?.muraTripoNode)
  assert.equal(step.customData.muraTripoNode.config.operation, 'image-to-model')
  assert.deepEqual(step.customData.muraTripoNode.inputs, [{ role: 'image', elementId: imageId }])
  await page.keyboard.press('Control+z')
  assert.deepEqual((await scene()).map(e => e.id), before)

  // Exercise a whole strip without executing a provider.
  const ids = ['menu-image-one', 'menu-image-two']
  await page.evaluate(({ imageId, ids }) => {
    const api = window.trial.api, image = api.getSceneElements().find(e => e.id === imageId)
    const strip = ids.map((id, i) => ({ ...image, id, x: image.x + i * 250, y: image.y - 340, boundElements: [],
      groupIds: ['mura-results:menu-test'], customData: { muraGenerationResult: { runId: 'menu-test' } } }))
    api.updateScene({ elements: [...api.getSceneElements(), ...window.trial.restoreElements(strip, null)] })
  }, { imageId, ids })
  await button('Fit board').click()
  await drop(false, button('Connect all 2 result images'))
  const stripMenu = page.getByRole('menu', { name: 'Create node from 2 images' })
  await stripMenu.waitFor()
  assert.equal(await stripMenu.getByRole('menuitem', { name: 'Image to mesh', exact: true }).count(), 0)
  await stripMenu.getByRole('menuitem', { name: 'Tripo (API)' }).click()
  const generator = (await scene()).find(e => e.customData?.muraGenerator?.provider === 'tripo')
  assert.equal(generator.customData.muraGenerator.tripo.operation, 'image-to-image')
  assert.deepEqual((await scene()).filter(e => e.endBinding?.elementId === generator.id).map(e => e.startBinding.elementId), ids)
  await page.keyboard.press('Control+z')
  await page.evaluate(ids => {
    const api = window.trial.api
    api.updateScene({ elements: api.getSceneElements().filter(e => !ids.includes(e.id)) })
  }, ids)
  assert.deepEqual((await scene()).map(e => e.id), before)
  console.log('PASS Blank image drops offer enabled compatible nodes, cancel cleanly, place and bind at the drop and undo together')
}
