const assert = require('node:assert/strict')
const { readFile } = require('node:fs/promises')
const { join } = require('node:path')

module.exports = async (app, page, { jobId, nativeFocus = false }) => {
  const mainId = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].id)
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Emulation.setFocusEmulationEnabled', { enabled: !nativeFocus })
  if (!nativeFocus) await page.evaluate(() => {
    window.testFocused = true; window.testVisible = true
    Object.defineProperty(document, 'hasFocus', { configurable: true, value: () => window.testFocused })
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => window.testVisible ? 'visible' : 'hidden' })
  })
  assert.equal(await app.evaluate(({ BrowserWindow }, id) => BrowserWindow.fromId(id).isVisible(), mainId), nativeFocus, 'Verification windows stay hidden unless explicitly requested')
  const ready = page.getByRole('button', { name: 'Go to generation', exact: true })
  const away = () => page.evaluate(() => window.trial.api.updateScene({ appState: { scrollX: -10000, scrollY: -10000 } }))
  const fit = () => page.evaluate(id => {
    const api = window.trial.api
    api.scrollToContent(api.getSceneElements().filter(e => e.customData?.muraGenerationResult?.runId === id), { fitToViewport: true, viewportZoomFactor: .7, maxZoom: 1, animate: false })
  }, jobId)
  const unread = async message => {
    await page.waitForTimeout(1400)
    assert.equal(await ready.isVisible(), true, message)
  }
  const focus = async () => {
    if (nativeFocus) await app.evaluate(({ BrowserWindow }, id) => { const w = BrowserWindow.fromId(id); w.restore(); w.focus() }, mainId)
    else await page.evaluate(() => {
      window.testFocused = true; window.testVisible = true
      document.dispatchEvent(new Event('visibilitychange')); window.dispatchEvent(new Event('focus'))
    })
    await page.waitForFunction(() => document.hasFocus(), undefined, { polling: 100 })
  }
  await away(); await focus(); await unread('Off-screen results must not be marked viewed')
  await page.getByRole('tab', { name: 'Second', exact: true }).click()
  await page.waitForFunction(() => window.trial.api.getSceneElements().length === 0)
  await unread('A different board must not consume the notification')
  await page.getByRole('tab', { name: 'Main board', exact: true }).click()
  await page.waitForFunction(id => window.trial.api.getSceneElements().some(e => e.customData?.muraGenerationResult?.runId === id), jobId)
  await page.evaluate(id => {
    const api = window.trial.api, image = api.getSceneElements().find(e => e.customData?.muraGenerationResult?.runId === id), s = api.getAppState()
    api.updateScene({ appState: { zoom: { value: 4 }, scrollX: s.width / 8 - image.x - image.width / 2, scrollY: s.height / 8 - image.y - image.height / 2 } })
  }, jobId)
  await unread('Seeing just one member of a batch must not clear all outputs')
  await fit(); await page.waitForTimeout(300); await away()
  await unread('A brief pass across the results must not dismiss them')
  await page.evaluate(() => {
    const api = window.trial.api
    api.updateScene({ elements: [...api.getSceneElements(), ...window.trial.restoreElements([
      { id: 'visibility-cover', type: 'rectangle', x: -5000, y: -5000, width: 20000, height: 20000, backgroundColor: '#000000', fillStyle: 'solid' },
    ], null)], captureUpdate: 'NEVER' })
  })
  await fit(); await unread('An opaque board object covering results must not count as viewing them')
  await away()
  await page.evaluate(() => {
    const api = window.trial.api
    api.updateScene({ elements: api.getSceneElements().filter(e => e.id !== 'visibility-cover'), captureUpdate: 'NEVER' })
  })
  const clipped = await page.evaluate(id => {
    const api = window.trial.api, image = api.getSceneElements().find(e => e.customData?.muraGenerationResult?.runId === id)
    api.updateScene({ elements: [...api.getSceneElements().map(e => e.id === image.id ? { ...e, frameId: 'visibility-frame', version: e.version + 1 } : e),
      ...window.trial.restoreElements([{ id: 'visibility-frame', type: 'frame', x: image.x, y: image.y, width: 4, height: image.height }], null)],
      appState: { frameRendering: { ...api.getAppState().frameRendering, enabled: true, clip: true } }, captureUpdate: 'NEVER' })
    return image.id
  }, jobId)
  await fit(); await unread('A result clipped away by a frame must remain unread')
  await away()
  await page.evaluate(id => {
    const api = window.trial.api
    api.updateScene({ elements: api.getSceneElements().filter(e => e.id !== 'visibility-frame').map(e => e.id === id ? { ...e, frameId: null, version: e.version + 1 } : e), captureUpdate: 'NEVER' })
  }, clipped)
  if (nativeFocus) await app.evaluate(({ BrowserWindow }) => {
    globalThis.focusProbe = new BrowserWindow({ width: 240, height: 120, title: 'Mura focus check' })
    globalThis.focusProbe.focus()
  })
  else await page.evaluate(() => { window.testFocused = false; window.dispatchEvent(new Event('blur')) })
  await page.waitForFunction(() => !document.hasFocus(), undefined, { polling: 100 })
  await fit(); await unread('Visible results in an unfocused window must remain unread')
  if (nativeFocus) {
    await app.evaluate(({ BrowserWindow }, id) => BrowserWindow.fromId(id).minimize(), mainId)
    assert.equal(await app.evaluate(({ BrowserWindow }, id) => BrowserWindow.fromId(id).isMinimized(), mainId), true)
    await page.waitForFunction(() => !document.hasFocus(), undefined, { polling: 100 })
    await unread('Minimized windows must not consume results')
    await app.evaluate(() => globalThis.focusProbe.destroy())
  } else {
    await page.evaluate(() => { window.testFocused = true; window.testVisible = false; document.dispatchEvent(new Event('visibilitychange')) })
    await unread('Hidden documents must not consume results even if focus is still reported')
  }
  await focus(); await page.waitForTimeout(400)
  assert.equal(await ready.isVisible(), true, 'Focus must start a fresh dwell period')
  // Playwright actionability checks may exceed the dwell in a hidden window.
  await away()
  await page.getByRole('button', { name: 'Settings', exact: true }).click()
  await page.getByRole('dialog', { name: 'Cache settings', exact: true }).waitFor()
  await fit()
  await unread('An open settings dialog must not count as looking at results')
  await page.keyboard.press('Escape')
  await page.locator('.excalidraw').focus()
  const before = await page.evaluate(() => {
    const { scrollX, scrollY, zoom } = window.trial.api.getAppState()
    return { scrollX, scrollY, zoom: zoom.value }
  })
  await ready.waitFor({ state: 'hidden', timeout: 4000 })
  assert.deepEqual(await page.evaluate(() => {
    const { scrollX, scrollY, zoom } = window.trial.api.getAppState()
    return { scrollX, scrollY, zoom: zoom.value }
  }), before, 'Passive acknowledgement must not move the camera')
  assert.equal(await page.getByRole('button', { name: 'Return to previous view', exact: true }).count(), 0, 'Passive viewing must not create a Back bookmark')
  assert.ok(await page.evaluate(id => JSON.parse(localStorage.getItem('mura-viewed-generations')).includes(id), jobId))
  if (!nativeFocus) await page.evaluate(() => { delete document.hasFocus; delete document.visibilityState })
  console.log(`PASS Passive viewing, partial/covered/clipped results, brief passes, background/dialog guards; ${nativeFocus ? 'native focus/minimize' : 'hidden window with simulated focus'} checks`)
}

module.exports.seed = async (app, page, project) => {
  await app.evaluate(({ dialog }, root) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [root] }) }, project)
  await page.getByRole('button', { name: 'Save project as...', exact: true }).click()
  await page.getByRole('status').filter({ hasText: /^Saved$/ }).waitFor()
  await page.getByRole('button', { name: 'New board', exact: true }).click()
  await page.getByRole('textbox', { name: 'Name', exact: true }).fill('Second')
  await page.getByRole('button', { name: 'Apply', exact: true }).click()
  await page.getByRole('dialog').waitFor({ state: 'hidden' })
  await page.getByRole('tab', { name: 'Main board', exact: true }).click()
  await page.getByRole('status').filter({ hasText: /^Board opened$/ }).waitFor()
  await page.waitForFunction(() => !document.querySelector('.save-button').disabled && !!window.trial)
  const manifest = JSON.parse(await readFile(join(project, 'project.json'), 'utf8'))
  const job = { id: 'visibility-fixture', projectId: manifest.id, boardId: manifest.boards.find(b => b.name === 'Main board').id,
    generatorId: 'fixture-generator', provider: 'comfyui', prompt: 'Fixture', sourceIds: [], createdAt: Date.now(), status: 'imported', message: 'Added to board',
    outputs: Array.from({ length: 4 }, (_, index) => ({ id: `output-${index}`, name: `output-${index}.png`, mimeType: 'image/png', bytes: 1 })) }
  await page.evaluate(job => {
    const api = window.trial.api, canvas = document.createElement('canvas')
    canvas.width = canvas.height = 128
    const context = canvas.getContext('2d'); context.fillStyle = '#b89252'; context.fillRect(0, 0, 128, 128)
    api.addFiles([{ id: 'fixture-image', dataURL: canvas.toDataURL('image/png'), mimeType: 'image/png', created: Date.now() }])
    api.updateScene({ elements: window.trial.restoreElements(job.outputs.map((output, index) => ({
      id: `result-${index}`, type: 'image', x: index * 160, y: 0, width: 128, height: 128, fileId: 'fixture-image', status: 'saved', scale: [1, 1],
      customData: { muraGenerationResult: { version: 1, runId: job.id, outputId: output.id, generatorId: job.generatorId, provider: job.provider, prompt: job.prompt, sourceIds: [] } },
    })), null), appState: { scrollX: -10000, scrollY: -10000 }, captureUpdate: 'IMMEDIATELY' })
  }, job)
  await app.evaluate(({ ipcMain, BrowserWindow }, job) => {
    ipcMain.removeHandler('mura:list-generations')
    ipcMain.handle('mura:list-generations', () => [job])
    BrowserWindow.getAllWindows()[0].webContents.send('mura:generation-changed')
  }, job)
  await page.getByRole('button', { name: 'Go to generation', exact: true }).filter({ hasText: '4 images ready' }).waitFor()
  return job.id
}
