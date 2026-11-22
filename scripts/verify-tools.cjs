// Two isolated Mura profiles share one disposable project and one loopback fixture.
const assert = require('node:assert/strict')
const { createServer } = require('node:http')
const { once } = require('node:events')
const { cp, mkdtemp, mkdir, readFile, writeFile } = require('node:fs/promises')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const { _electron } = require('playwright')
const repo = join(__dirname, '..')
let app, page, server
const errors = [], requests = []
const button = name => page.getByRole('button', { name, exact: true })
const addGenerator = () => page.getByRole('toolbar', { name: 'Board actions' }).getByRole('button', { name: 'Image generation', exact: true })
const settings = () => page.getByRole('dialog', { name: 'Settings', exact: true })
const check = name => settings().getByRole('checkbox', { name, exact: true })
async function launch(profile, folder) {
  const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE; delete env.ELECTRON_RENDERER_URL; delete env.MURA_LEGACY_BOARD
  app = await _electron.launch({ executablePath: require('electron'), args: [repo, '--verify-board', '--user-data-dir=' + profile], env })
  page = await app.firstWindow(); page.setDefaultTimeout(10000)
  page.on('pageerror', e => errors.push(e.message))
  assert.equal(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isVisible()), false)
  await app.evaluate(({ dialog }, path) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] }) }, folder)
  await page.waitForFunction(() => window.trial)
}
async function close() {
  const closed = page.waitForEvent('close')
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close())
  await closed; await app.close(); app = null
}
async function cleanBoardUI() {
  for (const name of ['Image generation', 'Open AI connections', 'Open ComfyUI', 'Unload models', 'Edit with AI', 'Drag generation connection', 'Jump to generator']) {
    assert.equal(await button(name).count(), 0, name + ' should not be offered when the tool is off')
  }
  assert.equal(await button('Import').count(), 1)
}
async function waitSaved() { await page.getByRole('status').filter({ hasText: /^Saved$/ }).waitFor() }
async function choose(id) {
  await page.evaluate(id => window.trial.api.updateScene({ appState: { selectedElementIds: { [id]: true }, selectedGroupIds: {} } }), id)
}
async function run() {
  server = createServer((req, res) => {
    requests.push(req.url)
    res.setHeader('Content-Type', 'application/json')
    res.end(JSON.stringify({ system: { comfyui_version: 'fixture', argv: [] } }))
  }).listen(0, '127.0.0.1'); await once(server, 'listening')
  const provider = JSON.stringify({ codexPath: '', comfyUrl: 'http://127.0.0.1:' + server.address().port, comfyInstallationId: '', comfyAutoStart: false })
  const root = await mkdtemp(join(tmpdir(), 'mura-optional-tools-'))
  const author = join(root, 'author'), reader = join(root, 'reader'), project = join(root, 'Project'), shared = join(root, 'Shared copy')
  await mkdir(project); await mkdir(author)
  await writeFile(join(author, 'generation-settings.json'), provider)
  await writeFile(join(author, 'tool-settings.json'), JSON.stringify({ showAll: false, imageGeneration: false }))
  await launch(author, project)
  await cleanBoardUI()
  await assert.rejects(page.evaluate(() => window.desktop.getComfyStatus()), /image generation is off|disabled|enable image generation/i)
  assert.deepEqual(requests, [], 'A disabled startup or direct IPC request contacted the provider')
  await button('Settings').click()
  await check('Show all Mura tools').click()
  await button('Done').click(); await addGenerator().waitFor()
  assert.deepEqual(await page.evaluate(async () => (await window.desktop.getToolSettings()).settings), { showAll: true, imageGeneration: false })
  await button('Save project as...').click(); await waitSaved()

  // Exercise a real generator and binding; use a synthetic result image rather than running a model.
  await button('Add note').click(); await addGenerator().click()
  const node = await page.evaluate(() => window.trial.api.getSceneElements().find(e => e.customData?.muraGenerator).id)
  const data = await page.evaluate(id => {
    const api = window.trial.api, canvas = document.createElement('canvas'); canvas.width = canvas.height = 24
    canvas.getContext('2d').fillStyle = '#6d29b8'; canvas.getContext('2d').fillRect(0, 0, 24, 24)
    const dataURL = canvas.toDataURL()
    api.addFiles([{ id: 'result-file', dataURL, mimeType: 'image/png', created: 1 }])
    const result = window.trial.restoreElements([{ id: 'shared-result', type: 'image', width: 96, height: 96, x: 50, y: 60, fileId: 'result-file', status: 'saved',
      customData: { name: 'Result.png', muraGenerationResult: { version: 1, runId: 'shared-run', outputId: 'result-file', generatorId: id, provider: 'codex', sourceIds: [], prompt: 'Fixture' } } }], null)
    api.updateScene({ elements: [...api.getSceneElements(), ...result] }); return dataURL
  }, node)
  await button('Save').click(); await waitSaved(); await close()
  const manifest = JSON.parse(await readFile(join(project, 'project.json'), 'utf8'))
  const boardPath = join(project, 'boards', manifest.boards[0].id + '.json')
  const before = JSON.parse(await readFile(boardPath, 'utf8'))
  const generationElements = b => b.elements.filter(e => e.customData?.muraGenerator || e.customData?.muraLink === 'generation' || e.customData?.muraGenerationResult)
  assert.equal(generationElements(before).length, 3, 'Fixture must contain a generator, a bound wire and a result')
  await cp(project, shared, { recursive: true })
  await launch(author, project); await addGenerator().waitFor()
  await button('Settings').click(); assert.equal(await check('Show all Mura tools').isChecked(), true)
  await button('Done').click(); await button('Add note').click(); await button('Save').click(); await waitSaved(); await close()
  // Excalidraw normalizes native arrow points/bounds on restore. Compare the off
  // round trip with the same edit on an enabled copy, not just a fresh first save.
  const enabledRoundTrip = JSON.parse(await readFile(boardPath, 'utf8'))
  console.log('PASS Show all exposes actions immediately and persists without running a job')

  requests.length = 0
  await launch(reader, shared)
  await cleanBoardUI()
  assert.deepEqual(await page.evaluate(async () => (await window.desktop.getToolSettings()).settings), { showAll: false, imageGeneration: false })
  // An existing connection, even one saved later, must stay idle while tools are off.
  await writeFile(join(reader, 'generation-settings.json'), provider)
  await button('Project menu').click(); await button('Open project').click()
  await page.waitForFunction(() => window.trial.api.getSceneElements().some(e => e.id === 'shared-result'))
  await choose('shared-result'); await button('Details').click()
  await button('Rename image').waitFor(); await cleanBoardUI()
  assert.equal(await page.evaluate(() => window.trial.api.getFiles()['result-file'].dataURL), data)
  await button('Fit board').click()
  const imagePoint = await page.evaluate(() => {
    const api = window.trial.api, s = api.getAppState(), e = api.getSceneElements().find(item => item.id === 'shared-result')
    return { x: s.offsetLeft + (s.scrollX + e.x + e.width / 2) * s.zoom.value, y: s.offsetTop + (s.scrollY + e.y + e.height / 2) * s.zoom.value }
  })
  await page.mouse.click(imagePoint.x, imagePoint.y, { button: 'right' })
  const menu = page.getByRole('menu', { name: 'Image actions' })
  await menu.getByRole('menuitem', { name: 'Copy image' }).waitFor()
  assert.equal(await menu.getByRole('menuitem', { name: /AI|generator|connected setup/i }).count(), 0)
  await page.keyboard.press('Escape')
  await button('Add note').click(); await button('Save').click(); await waitSaved(); await close()
  const after = JSON.parse(await readFile(join(shared, 'boards', manifest.boards[0].id + '.json'), 'utf8'))
  assert.ok(after.elements.length > before.elements.length, 'A real board edit must have been saved')
  const connections = b => generationElements(b).map(({ id, type, customData, fileId, startBinding, endBinding }) =>
    ({ id, type, customData, fileId, startBinding, endBinding }))
  assert.deepEqual(connections(after), connections(before), 'Disabling changed an authored node, connection or output')
  assert.deepEqual(generationElements(after), generationElements(enabledRoundTrip), 'Off must preserve the same geometry and data as a normal enabled round trip')
  assert.deepEqual(after.assets, before.assets, 'Saving while disabled changed image references')
  await launch(reader, shared); await cleanBoardUI()
  assert.deepEqual(requests, [], 'Opening, saving and reopening a shared board must never contact a provider')
  await button('Fit board').click()
  const inactive = page.locator('.inactive-generator[data-generator-id="' + node + '"]')
  const panStart = await page.evaluate(() => {
    const s = window.trial.api.getAppState()
    return { x: s.offsetLeft + s.width / 2, y: s.offsetTop + 100, scrollX: s.scrollX }
  })
  await page.mouse.move(panStart.x, panStart.y); await page.mouse.down({ button: 'middle' })
  await page.mouse.move(panStart.x + 48, panStart.y + 24, { steps: 5 }); await page.mouse.up({ button: 'middle' })
  await page.waitForFunction(({ id, start }) => {
    const api = window.trial.api, s = api.getAppState(), e = api.getSceneElements().find(item => item.id === id)
    const pill = document.querySelector('.inactive-generator')?.getBoundingClientRect()
    return s.scrollX !== start && pill && Math.abs(pill.left - s.offsetLeft - (s.scrollX + e.x) * s.zoom.value) < 2 &&
      Math.abs(pill.top - s.offsetTop - (s.scrollY + e.y) * s.zoom.value) < 2
  }, { id: node, start: panStart.scrollX })
  const bounds = await inactive.boundingBox()
  assert.ok(bounds, 'A saved generator needs a visible representation while off')
  await page.mouse.click(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2)
  await button('Enable image generation').waitFor()
  await page.evaluate(() => { window.priorBoard = window.trial.api })
  await button('Enable image generation').click(); await button('Open AI connections').waitFor()
  assert.equal(await page.evaluate(() => window.priorBoard === window.trial.api), true, 'Enabling should not replace the editor')
  assert.deepEqual(await page.evaluate(async () => (await window.desktop.getToolSettings()).settings), { showAll: false, imageGeneration: true })
  await button('Settings').click(); await check('Image generation').click(); await button('Done').click()
  await button('Enable image generation').waitFor(); await cleanBoardUI()
  assert.equal(await readFile(join(reader, 'generation-settings.json'), 'utf8'), provider)
  assert.ok(requests.every(path => path === '/system_stats'), 'Toggling should not run work')
  assert.deepEqual(errors, [])
  await close()
  console.log('PASS Fresh reader stays offline across restart, preserves shared nodes/wires/originals, enables from Details, and disables without reconfiguring providers')
}
run().catch(error => { console.error(error); process.exitCode = 1 }).finally(async () => {
  if (app) { await app.evaluate(({ app }) => app.exit()).catch(() => {}); await app.close().catch(() => {}) }
  if (server) { server.closeAllConnections(); server.close() }
})
