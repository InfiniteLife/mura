const assert = require('node:assert/strict')
const { _electron } = require('playwright')
const { mkdtemp, mkdir, readFile, writeFile } = require('node:fs/promises')
const { createServer } = require('node:http')
const { once } = require('node:events')
const { createHash } = require('node:crypto')
const { tmpdir } = require('node:os')
const { join, basename, dirname, sep } = require('node:path')
const { execFileSync } = require('node:child_process')
const repo = join(__dirname, '..'), output = join(repo, 'output/playwright/generation')
const appRoot = process.env.MURA_CHECK_APP_ROOT || repo
const liveInstallation = process.argv.includes('--live-installation')
const visibility = process.argv.includes('--generation-visibility')
const visibleTestWindow = process.argv.includes('--visible-test-window')
const hiddenWires = !visibleTestWindow && process.argv.includes('--generation-wires') && require('./fixtures/hidden-frames.cjs')
const quiet = process.argv.includes('--quiet-generation'), outputCount = quiet ? 4 : 1
const notifications = process.argv.includes('--generation-notifications')
const testFocus = process.argv.includes('--generation-focus')
const live = process.argv.includes('--live-comfy') || liveInstallation ? 'comfyui' : process.argv.includes('--live-codex') ? 'codex' : null
if (process.argv.includes('--generation-failure')) assert.equal(live, null, 'Failure checks must not use a real provider')
if (notifications || visibility) assert.equal(live, null, 'Notification checks must not use a real provider')
if (testFocus) assert.equal(live, null, 'Focus checks must not use a real provider')
const referenceArg = process.argv.indexOf('--reference')
let png
let app, page, server, submitted, upload, freed
let externalWork = false, unhealthyServer = false
let fixtureCanFinish = false
let ownedProfile
function stopOwnedTestServer() {
  if (!liveInstallation || !ownedProfile) return
  assert.equal(basename(ownedProfile), 'profile')
  assert.ok(basename(dirname(ownedProfile)).startsWith('mura-generation-ui-'))
  // Windows child processes can retain Playwright's debug pipe after Electron exits.
  // Stop only the server launched into this disposable profile, never an existing server.
  execFileSync('powershell.exe', ['-NoProfile', '-Command', `Get-CimInstance Win32_Process -Filter "Name='python.exe'" | Where-Object {
      $_.CommandLine -and $_.CommandLine.Contains($env:MURA_CHECK_OWNED_SERVER) -and $_.CommandLine -match '--port 8191( |$)'
    } | ForEach-Object { Stop-Process -Id $_.ProcessId -ErrorAction SilentlyContinue }`], {
    windowsHide: true, timeout: 15000, env: { ...process.env, MURA_CHECK_OWNED_SERVER: join(ownedProfile, 'comfy') + sep },
  })
}
async function waitForNative(predicate, arg, timeout = 10000) {
  const deadline = Date.now() + timeout
  while (!await page.evaluate(predicate, arg)) {
    assert.ok(Date.now() < deadline, 'Native operation did not reach its expected state')
    await new Promise(resolve => setTimeout(resolve, 100))
  }
}
async function fixture() {
  const catalog = {
    Text: { input: { required: { text: ['STRING', { multiline: true }], seed: ['INT', { min: 0, max: 1000 }] } } },
    LoadImage: { input: { required: { image: [['reference.png'], { image_upload: true }] } } },
    SaveImage: { input: { required: { images: ['IMAGE'], filename_prefix: ['STRING'] } }, output_node: true },
  }
  let started = 0
  server = createServer(async (req, res) => {
    const chunks = []; for await (const chunk of req) chunks.push(chunk)
    const body = Buffer.concat(chunks), send = value => { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(value)) }
    if (req.url === '/') { res.setHeader('Content-Type', 'text/html'); res.end('<title>Workflow editor</title><input id="workflow">') }
    else if (req.url === '/system_stats') {
      if (unhealthyServer) { res.statusCode = 500; send({ error: 'Fixture unhealthy' }) }
      else send({ system: { comfyui_version: 'fixture', argv: ['fixture.py'] } })
    }
    else if (req.url === '/queue') send({ queue_running: [], queue_pending: externalWork ? [['external-job']] : [] })
    else if (req.url === '/free') { freed = { method: req.method, body: JSON.parse(body) }; res.end() }
    else if (req.url === '/object_info') send(catalog)
    else if (req.url === '/upload/image') { upload = body; send({ name: 'uploaded.png', type: 'input', subfolder: '' }) }
    else if (req.url === '/prompt') {
      if (process.argv.includes('--generation-failure')) { res.statusCode = 400; send({ error: 'Fixture generation rejected' }) }
      else { submitted = JSON.parse(body); started = Date.now(); send({ prompt_id: 'fixture-one' }) }
    }
    else if (req.url === '/history/fixture-one') send(!fixtureCanFinish || Date.now() - started < 3500 ? {} : { 'fixture-one': { status: { completed: true }, outputs: { save: { images: Array.from({ length: outputCount }, (_, index) => ({ filename: `result-${index}.png`, type: 'output' })) } } } })
    else if (req.url.startsWith('/view?')) res.end(png)
    else { res.statusCode = 404; res.end() }
  })
  server.listen(0, '127.0.0.1'); await once(server, 'listening')
  return `http://127.0.0.1:${server.address().port}`
}
async function launch(profile) {
  const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE; delete env.ELECTRON_RENDERER_URL
  app = await _electron.launch({ executablePath: require('electron'), args: [appRoot, `--user-data-dir=${profile}`, '--verify-board', ...(visibleTestWindow ? ['--verify-visible'] : []), ...(hiddenWires ? hiddenWires.hiddenFrameArgs : [])], env })
  page = await app.firstWindow(); page.setDefaultTimeout(10000)
  if (hiddenWires) await hiddenWires.enableHiddenFrames(page)
  page.on('pageerror', error => console.error('Renderer error:', error.message))
  await page.waitForFunction(() => window.trial)
}
async function close() {
  const closed = page.waitForEvent('close')
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close())
  await closed
  stopOwnedTestServer()
  // The native close/save handshake finished; release Playwright's debugger transport.
  await app.close(); app = null
}
async function select(id) { await page.evaluate(id => window.trial.api.updateScene({ appState: { selectedElementIds: id ? { [id]: true } : {}, selectedGroupIds: {} } }), id) }
async function setView(view) {
  await page.evaluate(view => window.trial.api.updateScene({ appState: { ...view, zoom: { value: view.zoom } } }), view)
  await page.waitForFunction(view => {
    const s = window.trial.api.getAppState(); return s.scrollX === view.scrollX && s.scrollY === view.scrollY && s.zoom.value === view.zoom
  }, view)
  return view
}
async function connect(id) {
  await select(id)
  const source = page.getByRole('button', { name: 'Drag generation connection', exact: true }); await source.waitFor()
  const from = await source.boundingBox(), to = await page.locator('.generation-node').boundingBox()
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2); await page.mouse.down()
  await page.mouse.move(to.x + 15, to.y + to.height / 2, { steps: 8 }); await page.mouse.up()
}
async function waitForPaintedResult(jobId) {
  // These fixtures generate colored art; the SDK's undecoded-image placeholder is gray.
  await page.waitForFunction(id => {
    const api = window.trial.api, state = api.getAppState(), element = api.getSceneElements().find(e => e.customData?.muraGenerationResult?.runId === id)
    const canvas = document.querySelector('canvas.excalidraw__canvas.static')
    if (!element || !canvas) return false
    const scale = canvas.width / canvas.getBoundingClientRect().width, context = canvas.getContext('2d')
    for (const x of [0.2, 0.5, 0.8]) for (const y of [0.2, 0.5, 0.8]) {
      const color = context.getImageData((element.x + x * element.width + state.scrollX) * state.zoom.value * scale, (element.y + y * element.height + state.scrollY) * state.zoom.value * scale, 1, 1).data
      if (Math.max(...color.slice(0, 3)) - Math.min(...color.slice(0, 3)) > 8) return true
    }
    return false
  }, jobId)
}
async function run() {
  await mkdir(output, { recursive: true })
  if (process.argv.includes('--reopen-result')) {
    assert.ok(liveInstallation, 'Reopen verification currently targets the live installation result')
    const result = JSON.parse(await readFile(join(output, 'live-comfyui-result.json'), 'utf8'))
    ownedProfile = result.profile
    stopOwnedTestServer()
    await launch(result.profile)
    assert.equal(await page.evaluate(id => window.trial.api.getSceneElements().filter(e => e.customData?.muraGenerationResult?.runId === id).length, result.job.id), 1)
    assert.equal(JSON.parse(await readFile(join(result.profile, 'generation-jobs', result.job.id, 'job.json'), 'utf8')).job.status, 'imported')
    await waitForPaintedResult(result.job.id)
    await close()
    console.log('PASS REAL ComfyUI saved output reopens exactly once; native close and owned test-server cleanup finish')
    return
  }
  const root = await mkdtemp(join(tmpdir(), 'mura-generation-ui-')), profile = join(root, 'profile'), project = join(root, 'Project')
  ownedProfile = profile
  await mkdir(project)
  await require('./fixtures/generation-profile.cjs')(profile)
  await launch(profile)
  if (testFocus) {
    await require('./verify-generation-focus.cjs')(app, page, project)
    await close(); return
  }
  if (visibility) {
    // Viewport checks do not need ComfyUI discovery, settings writes or model execution.
    const check = require('./verify-generation-visibility.cjs')
    const jobId = await check.seed(app, page, project)
    await check(app, page, { jobId, nativeFocus: visibleTestWindow })
    await close()
    return
  }
  if (process.argv.includes('--unload-comfy')) {
    const url = await fixture()
    await page.evaluate(url => window.desktop.setGenerationSettings({ codexPath: '', comfyUrl: url, comfyInstallationId: '', comfyAutoStart: false }), url)
    const unload = page.getByRole('button', { name: 'Unload models', exact: true })
    await unload.click()
    await page.getByRole('status').filter({ hasText: 'Model unload requested' }).waitFor()
    assert.deepEqual(freed, { method: 'POST', body: { unload_models: true, free_memory: true } })
    freed = undefined; externalWork = true
    await unload.click()
    await page.getByRole('alert').filter({ hasText: /running or queued work/ }).waitFor()
    await page.screenshot({ path: join(output, 'error-notification.png'), animations: 'disabled' })
    assert.equal(freed, undefined, 'External jobs must block unloading')
    server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); server = null
    await unload.click()
    await page.getByRole('status').filter({ hasText: /Nothing to unload/ }).waitFor()
    assert.equal(await page.getByRole('alert').filter({ hasText: /ComfyUI is not running/ }).count(), 0)
    const toast = page.locator('.notification-toast')
    await toast.getByRole('button', { name: 'Dismiss notification' }).click()
    await toast.waitFor({ state: 'hidden' })
    await page.getByRole('button', { name: 'Notification log', exact: true }).click()
    const log = page.getByRole('dialog', { name: 'Notification log', exact: true })
    await log.getByText(/running or queued work/).waitFor()
    await page.keyboard.press('Escape')
    await page.locator('.app-header').getByRole('button', { name: 'Open ComfyUI', exact: true }).click()
    await toast.getByRole('button', { name: 'View notification details' }).click()
    await log.getByText(/Error invoking remote method 'mura:open-comfy-ui'/).waitFor()
    await page.screenshot({ path: join(output, 'notification-log.png') })
    await log.getByRole('button', { name: 'Close', exact: true }).click()
    await page.locator('.app-header').getByRole('button', { name: 'Open ComfyUI', exact: true }).click()
    await toast.waitFor()
    await page.mouse.move(5, 5)
    await toast.waitFor({ state: 'hidden', timeout: 12000 })
    assert.equal(await page.locator('.workspace > .error').count(), 0, 'Errors must not create a full-width banner')
    await page.getByRole('button', { name: 'Image generation', exact: true }).click()
    await page.getByRole('button', { name: 'Generate image', exact: true }).click()
    await toast.filter({ hasText: 'Save this board' }).waitFor()
    // A retained server failure must not turn a later connection refusal into an unload error.
    const unhealthyUrl = await fixture(); unhealthyServer = true
    await page.evaluate(url => window.desktop.setGenerationSettings({ codexPath: '', comfyUrl: url, comfyInstallationId: '', comfyAutoStart: false }), unhealthyUrl)
    assert.equal((await page.evaluate(() => window.desktop.getComfyStatus())).state, 'failed')
    server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); server = null
    assert.equal(await page.evaluate(() => window.desktop.unloadComfyModels()), 'not-running')
    await toast.getByRole('button', { name: 'Dismiss notification' }).click()
    await page.getByRole('button', { name: 'Generate image', exact: true }).click()
    await toast.filter({ hasText: 'Save this board' }).waitFor()
    await app.evaluate(({ dialog }) => { dialog.showMessageBox = async () => ({ response: 1, checkboxChecked: false }) })
    await close()
    console.log('PASS Unload is harmless when stopped; real failures have dismissible, expiring notifications with retained details')
    return
  }
  if (process.argv.includes('--open-comfy')) {
    const url = await fixture()
    await app.evaluate(({ shell, ipcMain }) => {
      globalThis.openedComfyUrls = []; globalThis.comfyStartRequests = 0
      shell.openExternal = async url => { globalThis.openedComfyUrls.push(url) }
      ipcMain.removeHandler('mura:start-local-comfy')
      ipcMain.handle('mura:start-local-comfy', () => { globalThis.comfyStartRequests++; throw new Error('GUI shortcut must not start a server') })
    })
    await page.getByRole('button', { name: 'Open AI connections', exact: true }).click()
    const connections = page.getByRole('dialog', { name: 'AI connections', exact: true })
    await connections.getByRole('button', { name: 'Choose another installation...' }).waitFor()
    await page.waitForFunction(() => !document.querySelector('.comfy-settings input[type=url]').disabled)
    const address = connections.getByLabel('Local ComfyUI address')
    const typedUrl = url.replace('127.0.0.1', 'localhost')
    await address.fill(typedUrl)
    await connections.getByRole('button', { name: 'Done', exact: true }).click()
    await connections.waitFor({ state: 'hidden' })
    assert.equal(await page.evaluate(async () => (await window.desktop.getGenerationSettings()).settings.comfyUrl), typedUrl, 'An explicitly edited address is saved')
    await page.getByRole('button', { name: 'Open AI connections', exact: true }).click()
    await page.waitForFunction(url => document.querySelector('.comfy-settings input[type=url]')?.value === url, typedUrl)
    await page.evaluate(async url => {
      await window.desktop.setGenerationSettings({ codexPath: '', comfyUrl: url, comfyInstallationId: '', comfyAutoStart: false })
      await window.desktop.getComfyStatus()
    }, url)
    await connections.getByRole('button', { name: 'Done', exact: true }).click()
    await connections.waitFor({ state: 'hidden' })
    assert.equal(await page.evaluate(async () => (await window.desktop.getGenerationSettings()).settings.comfyUrl), url, 'An untouched dialog must not overwrite the newer working address')
    // A server started externally may be running despite an older displayed status.
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('mura:comfy-status', { state: 'stopped', message: 'Older status', url: '' }))
    const openGui = page.locator('.app-header').getByRole('button', { name: 'Open ComfyUI', exact: true })
    await openGui.click()
    const tab = page.getByRole('tab', { name: 'ComfyUI', exact: true })
    await tab.waitFor({ timeout: 4000 })
    assert.equal(await tab.getAttribute('aria-selected'), 'true')
    const guest = () => app.evaluate(({ BrowserWindow }) => {
      const view = BrowserWindow.getAllWindows()[0].contentView.children.find(c => c.webContents)
      return view && { id: view.webContents.id, url: view.webContents.getURL(), visible: view.getVisible(), bounds: view.getBounds() }
    })
    const check = await guest()
    assert.equal(check.url, url + '/'); assert.ok(check.visible && check.bounds.y >= 40 && check.bounds.height > 100)
    const guestState = id => app.evaluate(({ webContents }, id) => webContents.fromId(id).executeJavaScript(
      "({ bridge: typeof window.desktop, node: typeof require, workflow: document.querySelector('#workflow').value })"), id)
    assert.deepEqual(await guestState(check.id), { bridge: 'undefined', node: 'undefined', workflow: '' })
    await app.evaluate(({ webContents }, id) => webContents.fromId(id).executeJavaScript("document.querySelector('#workflow').value = 'unsaved edit'"), check.id)
    await page.getByRole('tab', { name: 'Untitled board' }).click()
    assert.equal((await guest()).visible, false)
    await tab.click()
    assert.equal((await guest()).id, check.id, 'Switching back must preserve the live workflow')
    assert.equal((await guestState(check.id)).workflow, 'unsaved edit')
    const useWorkflow = page.getByRole('button', { name: 'Use on board', exact: true })
    await useWorkflow.click()
    await page.getByRole('toolbar', { name: 'Workflow editor' }).getByRole('alert').filter({ hasText: /not ready/i }).waitFor()
    assert.equal(await page.evaluate(() => window.trial.api.getSceneElements().length), 0)
    await app.evaluate(({ webContents }, id) => webContents.fromId(id).executeJavaScript(`window.app = {
      extensionManager: { workflow: { activeWorkflow: { filename: 'Lighting study' } } },
      async graphToPrompt() { return { workflow: { nodes: [] }, output: {
        text: { class_type: 'Text', inputs: { text: document.querySelector('#workflow').value, seed: 7 } },
        save: { class_type: 'SaveImage', inputs: { images: ['text', 0], filename_prefix: 'lighting' } }
      } } }
    }; void 0`), check.id)
    await useWorkflow.click()
    await page.locator('.generation-node').waitFor()
    const config = await page.evaluate(() => {
      const api = window.trial.api, nodes = api.getSceneElements().filter(e => e.customData?.muraGenerator)
      return nodes.length === 1 && api.getAppState().selectedElementIds[nodes[0].id] && nodes[0].customData.muraGenerator
    })
    assert.equal(config.provider, 'comfyui'); assert.equal(config.workflow.name, 'Lighting study')
    assert.deepEqual(config.workflow.graph.text.inputs, { text: 'unsaved edit', seed: 7 })
    assert.deepEqual(config.workflow.graph.save.inputs.images, ['text', 0])
    assert.equal(submitted, undefined, 'Use on board must never queue the workflow')
    assert.equal((await guest()).visible, false)
    await app.evaluate(({ dialog }, dir) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [dir] }) }, project)
    await page.getByRole('button', { name: 'Save project as...', exact: true }).click()
    await page.getByRole('status').filter({ hasText: /^Saved$/ }).waitFor()
    await tab.click()
    await page.getByRole('button', { name: 'Close ComfyUI tab' }).click()
    await tab.waitFor({ state: 'hidden' })
    assert.equal(await guest(), undefined)
    await page.getByRole('button', { name: 'Open AI connections', exact: true }).click()
    await connections.getByRole('button', { name: 'Open ComfyUI', exact: true }).click()
    await connections.waitFor({ state: 'hidden' })
    await tab.waitFor()
    assert.notEqual((await guest()).id, check.id, 'Reopening creates a fresh editor without starting another server')
    await page.getByRole('button', { name: 'Close ComfyUI tab' }).click()
    await tab.waitFor({ state: 'hidden' })
    server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); server = null
    await openGui.click()
    await page.getByRole('alert').filter({ hasText: /ComfyUI is not running.*AI connections/ }).waitFor()
    assert.deepEqual(await app.evaluate(() => globalThis.openedComfyUrls), [], 'The tab must not open an external browser')
    assert.equal(await app.evaluate(() => globalThis.comfyStartRequests), 0)
    await close()
    await launch(profile)
    assert.deepEqual(await page.evaluate(() => window.trial.api.getSceneElements().find(e => e.customData?.muraGenerator)?.customData.muraGenerator), config)
    await close()
    console.log('PASS Isolated ComfyUI tab preserves edits; Use on board captures a node that survives reopen without queueing a job')
    return
  }
  if (process.argv.includes('--status-ordering')) {
    await app.evaluate(({ ipcMain }) => {
      ipcMain.removeHandler('mura:get-comfy-status')
      ipcMain.handle('mura:get-comfy-status', () => ({ state: 'starting', message: 'Starting fixture', url: 'http://127.0.0.1:8188' }))
      ipcMain.removeHandler('mura:list-comfy-installations')
      ipcMain.handle('mura:list-comfy-installations', () => new Promise(resolve => { globalThis.finishTestDiscovery = resolve }))
    })
    await page.getByRole('button', { name: 'Open AI connections', exact: true }).click()
    await app.evaluate(async ({ BrowserWindow }) => {
      BrowserWindow.getAllWindows()[0].webContents.send('mura:comfy-status', { state: 'ready', message: 'Ready after startup', url: 'http://127.0.0.1:8188' })
      await new Promise(resolve => setTimeout(resolve, 100))
      globalThis.finishTestDiscovery([])
    })
    const dialog = page.getByRole('dialog', { name: 'AI connections', exact: true })
    await dialog.getByRole('status').filter({ hasText: 'Ready after startup' }).waitFor({ timeout: 2000 })
    assert.equal(await dialog.getByRole('button', { name: 'Start ComfyUI', exact: true }).isEnabled(), true)
    await dialog.getByRole('button', { name: 'Done', exact: true }).click()
    await close()
    console.log('PASS Newer ComfyUI status is not overwritten by delayed installation discovery')
    return
  }
  await page.getByRole('button', { name: 'Open AI connections', exact: true }).click()
  const connections = page.getByRole('dialog', { name: 'AI connections', exact: true })
  assert.equal(await connections.getByLabel('Start automatically when Mura opens', { exact: true }).isChecked(), false)
  await connections.getByLabel('ComfyUI installation', { exact: true }).waitFor()
  await connections.getByRole('button', { name: 'Start ComfyUI', exact: true }).waitFor()
  if (!live) {
    const installation = join(root, 'Fixture ComfyUI')
    await mkdir(join(installation, '.venv/Scripts'), { recursive: true })
    await writeFile(join(installation, 'main.py'), '# UI registration fixture: never started')
    await writeFile(join(installation, '.venv/Scripts/python.exe'), '')
    await app.evaluate(({ dialog }, folder) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [folder] }) }, installation)
    await connections.getByRole('button', { name: 'Choose another installation...', exact: true }).click()
    await waitForNative(async () => !!(await window.desktop.getGenerationSettings()).settings.comfyInstallationId)
    await connections.getByLabel('Start automatically when Mura opens', { exact: true }).check()
    await waitForNative(async () => (await window.desktop.getGenerationSettings()).settings.comfyAutoStart === true)
    await connections.getByLabel('Start automatically when Mura opens', { exact: true }).uncheck()
    await waitForNative(async () => (await window.desktop.getGenerationSettings()).settings.comfyAutoStart === false)
    await connections.getByLabel('ComfyUI installation', { exact: true }).selectOption('')
    await waitForNative(async () => (await window.desktop.getGenerationSettings()).settings.comfyInstallationId === '')
    console.log('PASS Native installation choice and startup opt-in persist; turning startup off is saved immediately')
  }
  await connections.getByRole('button', { name: 'Done', exact: true }).click()
  console.log('PASS ComfyUI setup is accessible without a node; startup is off by default')
  png = Buffer.from(await page.evaluate(() => {
    const canvas = document.createElement('canvas'); canvas.width = canvas.height = 128
    const context = canvas.getContext('2d'); context.fillStyle = '#b89252'; context.fillRect(0, 0, 128, 128)
    return canvas.toDataURL('image/png').split(',')[1]
  }), 'base64')
  await app.evaluate(({ dialog }, root) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [root] }) }, project)
  await page.getByRole('button', { name: 'Save project as...', exact: true }).click()
  await page.getByRole('status').filter({ hasText: /^Saved$/ }).waitFor()
  await page.getByRole('button', { name: 'New board', exact: true }).click()
  await page.getByRole('textbox', { name: 'Name', exact: true }).fill('Second')
  await page.getByRole('button', { name: 'Apply', exact: true }).click(); await page.getByRole('dialog').waitFor({ state: 'hidden' })
  await page.getByRole('tab', { name: 'Main board', exact: true }).click()
  await page.getByRole('button', { name: 'Add note', exact: true }).click()
  const noteId = await page.evaluate(() => {
    const api = window.trial.api, note = api.getSceneElements().find(e => e.customData?.muraNote)
    api.updateScene({ elements: api.getSceneElements().map(e => e.type === 'text' && e.containerId === note.id ? { ...e, text: 'Paint this forest at sunset. Keep the stone arch and lantern.', originalText: 'Paint this forest at sunset. Keep the stone arch and lantern.', version: e.version + 1 } : e) })
    return note.id
  })
  await page.getByRole('button', { name: 'Image generation', exact: true }).click()
  await page.getByRole('region', { name: 'Generation settings' }).waitFor()
  assert.equal(await page.getByLabel('Provider', { exact: true }).inputValue(), 'codex')
  await page.getByLabel('Additional prompt', { exact: true }).fill('An amber lantern beside a stone arch in a misty pine forest. Painterly game concept art, no text.')
  assert.equal(await page.evaluate(() => window.trial.api.getSceneElements().filter(e => e.customData?.muraGenerator).length), 1)
  assert.equal(await page.locator('.excalidraw').count(), 1, 'Opening Details must retain exactly one editor')
  assert.equal(await page.locator('.generation-node').evaluate(element => {
    const node = element.getBoundingClientRect(), canvas = document.querySelector('.board-canvas').getBoundingClientRect()
    return node.left >= canvas.left && node.right <= canvas.right && node.top >= canvas.top && node.bottom <= canvas.bottom
  }), true, 'New node must remain visible after the Details panel opens')
  await page.screenshot({ path: join(output, 'generation-details.png') })
  console.log('PASS Compact generation card and editable settings in existing Details panel')
  const generatorId = await page.locator('.generation-node').getAttribute('data-generator-id')
  if (quiet) assert.equal(await page.evaluate(id => window.trial.api.getSceneElements().find(e => e.id === id).height, generatorId), 64, 'New nodes must use the compact C proportions')
  if (quiet) assert.equal(await page.evaluate(id => window.trial.api.getSceneElements().find(e => e.id === id).opacity, generatorId), 0, 'The native hit target must not show rectangular corners behind the pill')
  if (quiet) {
    const original = await page.evaluate(id => { const node = window.trial.api.getSceneElements().find(e => e.id === id); return { x: node.x, y: node.y } }, generatorId)
    const pill = await page.locator('.generation-node').boundingBox()
    await page.mouse.move(pill.x + pill.width * .65, pill.y + pill.height * .8); await page.mouse.down()
    await page.mouse.move(pill.x + pill.width * .65 + 50, pill.y + pill.height * .8 + 40, { steps: 8 }); await page.mouse.up()
    await page.waitForFunction(({ id, original }) => { const node = window.trial.api.getSceneElements().find(e => e.id === id); return node.x !== original.x && node.y !== original.y && node.height === 64 }, { id: generatorId, original })
  }
  await page.getByRole('button', { name: 'Disconnect Note', exact: true }).click()
  await connect(noteId)
  await page.waitForFunction(() => window.trial.api.getSceneElements().filter(e => e.customData?.muraLink === 'generation').length === 1)
  const reference = referenceArg >= 0 ? process.argv[referenceArg + 1] : join(root, 'reference.png')
  if (referenceArg < 0) await writeFile(reference, png)
  await page.locator('input[type=file]').setInputFiles(reference)
  await page.waitForFunction(() => window.trial.api.getSceneElements().some(e => e.type === 'image'))
  const imageId = await page.evaluate(noteId => {
    const api = window.trial.api, note = api.getSceneElements().find(e => e.id === noteId), image = api.getSceneElements().find(e => e.type === 'image')
    api.updateScene({ elements: api.getSceneElements().map(e => e.id === image.id ? { ...e, x: note.x + note.width + 80, y: note.y, width: 220, height: 220, version: e.version + 1 } : e) })
    return image.id
  }, noteId)
  await page.getByRole('button', { name: 'Fit board', exact: true }).click()
  await connect(imageId)
  await page.waitForFunction(() => window.trial.api.getSceneElements().filter(e => e.customData?.muraLink === 'generation').length === 2)
  await select(generatorId)
  await page.getByLabel('Additional prompt', { exact: true }).fill('Generate one painterly game environment concept image, without text.')
  console.log('PASS Real pointer drags connect both a note and an original image')
  if (process.argv.includes('--generation-wires')) {
    await require('./verify-generation-wires.cjs')(page, { noteId, imageId, generatorId })
    await page.screenshot({ path: join(output, 'generation-wires.png') })
    await require('./verify-image-connection-menu.cjs')(page, imageId, output)
    await close(); await launch(profile)
    await page.waitForFunction(() => window.trial.api.getSceneElements().filter(e => e.customData?.muraLink === 'generation').every(e => e.locked && e.opacity === 0))
    assert.equal(await page.locator('[data-generation-wire]').count(), 2)
    await close(); return
  }
  const provider = live || 'comfyui'
  if (provider === 'comfyui') {
    await page.getByLabel('Provider', { exact: true }).selectOption('comfyui')
    const url = liveInstallation ? 'http://127.0.0.1:8191' : live ? 'http://127.0.0.1:8190' : await fixture()
    await page.getByRole('button', { name: 'AI connections...', exact: true }).click()
    const dialog = page.getByRole('dialog', { name: 'AI connections', exact: true })
    if (liveInstallation) {
      const installed = (await page.evaluate(() => window.desktop.listComfyInstallations())).find(entry => entry.name === '3D Gen Studio')
      assert.ok(installed, '3D Gen Studio installation was not detected')
      await dialog.getByLabel('ComfyUI installation', { exact: true }).selectOption(installed.id)
      await waitForNative(async id => (await window.desktop.getGenerationSettings()).settings.comfyInstallationId === id, installed.id)
      await dialog.getByText('Connection address', { exact: true }).click()
    }
    await dialog.getByLabel('Local ComfyUI address', { exact: true }).fill(url)
    await dialog.getByRole('button', { name: 'Start ComfyUI', exact: true }).click()
    await waitForNative(async () => {
      const setupError = document.querySelector('.comfy-settings .entry-error')?.textContent
      if (setupError) throw new Error(setupError)
      const status = await window.desktop.getComfyStatus()
      if (status.state === 'failed') throw new Error(status.message)
      return status.state === 'ready'
    }, undefined, 120000)
    await dialog.getByRole('button', { name: 'Done', exact: true }).click(); await dialog.waitFor({ state: 'hidden' })
    if (liveInstallation) {
      await page.getByLabel('Workflow', { exact: true }).selectOption('qwen-image-edit')
      await page.waitForFunction(() => window.trial.api.getSceneElements().find(e => e.customData?.muraGenerator)?.customData.muraGenerator.workflow?.libraryId === 'qwen-image-edit')
      await page.getByText('Workflow settings', { exact: true }).click()
      await page.getByLabel('KSampler / seed', { exact: true }).fill('43')
      console.log('PASS Existing 3D Gen Studio started without downloads; named Qwen editing preset is bound automatically')
    } else {
    const workflow = live ? join(repo, 'examples/generation/z-image-turbo-img2img-api.json') : join(root, 'fixture-api.json')
    if (!live) await writeFile(workflow, JSON.stringify({ prompt: { class_type: 'Text', inputs: { text: 'before', seed: 1 } }, reference: { class_type: 'LoadImage', inputs: { image: 'reference.png' } }, save: { class_type: 'SaveImage', inputs: { images: ['reference', 0], filename_prefix: 'mura' } } }))
    await app.evaluate(({ dialog }, path) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] }) }, workflow)
    await page.getByText('Advanced workflow', { exact: true }).click()
    await page.getByRole('button', { name: 'Import custom workflow...', exact: true }).click()
    await page.getByLabel('Workflow name', { exact: true }).fill('My image workflow')
    await page.getByRole('button', { name: 'Save to library', exact: true }).click()
    const saved = (await page.evaluate(() => window.desktop.listGenerationWorkflows())).entries.find(entry => entry.name === 'My image workflow')
    assert.ok(saved)
    await page.getByLabel('Workflow', { exact: true }).selectOption(saved.id)
    await page.waitForFunction(id => window.trial.api.getSceneElements().find(e => e.customData?.muraGenerator).customData.muraGenerator.workflow.libraryId === id, saved.id)
    await page.getByText('Workflow settings', { exact: true }).click()
    await page.getByLabel(live ? 'KSampler / seed' : 'Text / seed', { exact: true }).fill('43')
    console.log('PASS Workflow bindings and editable parameters use the existing Details panel')
    }
  }
  await assert.rejects(page.evaluate(() => window.desktop.setGenerationSettings({ codexPath: 'C:/Windows/System32/calc.exe', comfyUrl: 'http://127.0.0.1:8190' })), /native file chooser/)
  await page.getByRole('button', { name: 'Generate image', exact: true }).click()
  if (process.argv.includes('--generation-failure')) {
    const toast = page.locator('.notification-toast')
    await toast.filter({ hasText: 'Fixture generation rejected' }).waitFor()
    assert.equal(await page.locator('.generation-node-status').filter({ hasText: /Needs attention|failed/i }).count(), 0, 'A completed failure must not leave a permanent canvas warning')
    assert.equal(await page.getByRole('button', { name: 'Go to generation', exact: true }).count(), 0, 'A failed job is no longer active')
    await page.locator('.generation-details .entry-error').filter({ hasText: 'Fixture generation rejected' }).waitFor()
    await page.mouse.move(5, 5)
    await toast.waitFor({ state: 'hidden', timeout: 12000 })
    await page.getByRole('button', { name: 'Notification log', exact: true }).click()
    await page.getByRole('dialog', { name: 'Notification log', exact: true }).getByText(/Fixture generation rejected/).waitFor()
    await page.keyboard.press('Escape')
    await page.getByRole('tab', { name: 'Second', exact: true }).click()
    await page.waitForFunction(() => window.trial.api.getSceneElements().length === 0)
    await page.getByRole('tab', { name: 'Main board', exact: true }).click()
    await page.locator('.generation-node').waitFor()
    assert.equal(await toast.count(), 0, 'Revisiting a board must not notify an old failure again')
    await close(); await launch(profile)
    await page.locator('.generation-node').waitFor()
    await select(generatorId)
    await page.locator('.generation-details .entry-error').filter({ hasText: 'Fixture generation rejected' }).waitFor()
    assert.equal(await page.locator('.generation-node-status').filter({ hasText: /Needs attention|failed/i }).count(), 0)
    assert.equal(await page.locator('.notification-toast').count(), 0, 'Restart must not re-notify a historical failure')
    await page.getByRole('button', { name: 'Generate image', exact: true }).click()
    await page.locator('.notification-toast').filter({ hasText: 'Fixture generation rejected' }).waitFor()
    await close()
    console.log('PASS Failed generations use an expiring notification, retain diagnostic details, and do not leave stale node or activity warnings')
    return
  }
  await page.getByRole('button', { name: 'Cancel generation', exact: true }).waitFor()
  const checkToolTransition = !live && !quiet && !notifications
  async function toggleTool(blocked = false) {
    await page.getByRole('button', { name: 'Settings', exact: true }).click()
    const settings = page.getByRole('dialog', { name: 'Settings', exact: true })
    const choice = settings.getByRole('checkbox', { name: 'Image generation', exact: true })
    await choice.click()
    if (blocked) {
      await settings.getByRole('alert').filter({ hasText: /finish|cancel/i }).waitFor()
      assert.equal(await choice.isChecked(), true, 'A refused change must keep the tool enabled')
    }
    await settings.getByRole('button', { name: 'Done', exact: true }).click()
  }
  if (checkToolTransition) await toggleTool(true)
  if (notifications) {
    await page.getByRole('button', { name: 'Go to generation', exact: true }).click()
    await page.getByRole('button', { name: 'Go to generation', exact: true }).waitFor()
  }
  if (quiet) await page.getByRole('button', { name: 'Go to generation', exact: true }).waitFor()
  await page.screenshot({ path: join(output, `${provider}-running.png`) })
  await page.getByRole('tab', { name: 'Second', exact: true }).click()
  await page.waitForFunction(() => window.trial.api.getSceneElements().length === 0)
  // Complete on the inactive board even when hidden-window screenshots are slow.
  fixtureCanFinish = true
  const otherView = quiet && await setView({ scrollX: 1234, scrollY: -567, zoom: .65 })
  const jobRoot = join(profile, 'generation-jobs')
  let job, jobId
  const deadline = Date.now() + (live ? 15 * 60 * 1000 : 20000)
  while (Date.now() < deadline) {
    const ids = await require('node:fs/promises').readdir(jobRoot)
    jobId = ids[0]
    if (jobId) {
      job = JSON.parse(await readFile(join(jobRoot, jobId, 'job.json'), 'utf8')).job
      if (job.status !== 'running') break
    }
    await new Promise(resolve => setTimeout(resolve, 500))
  }
  assert.equal(job?.status, 'completed', job?.error || 'Generation did not complete')
  assert.equal(await page.evaluate(() => window.trial.api.getSceneElements().length), 0, 'Inactive-board output must not land on the current board')
  if (checkToolTransition) {
    await page.getByRole('button', { name: 'Results on another board', exact: true }).waitFor()
    await toggleTool()
    await page.getByRole('tab', { name: 'Main board', exact: true }).click()
    await page.locator('.inactive-generator').waitFor()
    assert.equal(await page.evaluate(() => window.trial.api.getSceneElements().some(e => e.customData?.muraGenerationResult)), false)
    assert.equal(JSON.parse(await readFile(join(jobRoot, jobId, 'job.json'), 'utf8')).job.status, 'completed')
    await toggleTool()
    console.log('PASS A running job prevents disabling; finished output stays pending while off')
  } else if (quiet) {
    assert.deepEqual(await page.evaluate(() => { const { scrollX, scrollY, zoom } = window.trial.api.getAppState(); return { scrollX, scrollY, zoom: zoom.value } }), otherView, 'Completion must not move the current view')
    await page.keyboard.press('Alt+j')
  } else await page.getByRole('tab', { name: 'Main board', exact: true }).click()
  await page.waitForFunction(id => window.trial.api.getSceneElements().some(e => e.customData?.muraGenerationResult?.runId === id), jobId)
  await page.locator('.generation-node-status').filter({ hasText: /Done/ }).waitFor()
  const projectJson = JSON.parse(await readFile(join(project, 'project.json'), 'utf8'))
  const mainId = projectJson.boards.find(b => b.name === 'Main board').id
  const board = JSON.parse(await readFile(join(project, 'boards', `${mainId}.json`), 'utf8'))
  const generated = board.elements.filter(e => e.customData?.muraGenerationResult?.runId === jobId)
  assert.equal(generated.length, outputCount)
  const asset = board.assets[generated[0].fileId]
  const staged = await readFile(join(jobRoot, jobId, `${job.outputs[0].id}.png`))
  assert.equal(asset.hash, createHash('sha256').update(staged).digest('hex'))
  if (!live) { assert.equal(upload.includes(png), true); assert.equal(submitted.prompt.prompt.inputs.seed, 43); assert.match(submitted.prompt.prompt.inputs.text, /forest at sunset/) }
  if (notifications) {
    const ready = page.getByRole('button', { name: 'Go to generation', exact: true })
    await ready.filter({ hasText: '1 image ready' }).waitFor()
    await page.getByRole('tab', { name: 'Second', exact: true }).click()
    await page.waitForFunction(() => window.trial.api.getSceneElements().length === 0)
    const before = await setView({ scrollX: 1400, scrollY: -600, zoom: .7 })
    await app.evaluate(({ ipcMain }) => {
      globalThis.originalSaveHandler = ipcMain._invokeHandlers.get('mura:save-project')
      ipcMain.removeHandler('mura:save-project')
      ipcMain.handle('mura:save-project', () => { throw new Error('Fixture save denied') })
    })
    await ready.click()
    await page.getByRole('alert').filter({ hasText: 'Fixture save denied' }).waitFor()
    assert.equal(await ready.isVisible(), true, 'A failed visit must not dismiss an unread completion')
    await app.evaluate(({ ipcMain }) => {
      ipcMain.removeHandler('mura:save-project'); ipcMain.handle('mura:save-project', globalThis.originalSaveHandler)
    })
    await ready.click()
    await page.waitForFunction(id => window.trial.api.getSceneElements().some(e => e.customData?.muraGenerationResult?.runId === id), jobId)
    await ready.waitFor({ state: 'hidden' })
    await page.getByRole('button', { name: 'Return to previous view', exact: true }).click()
    await page.waitForFunction(view => { const s = window.trial.api.getAppState(); return s.scrollX === view.scrollX && s.scrollY === view.scrollY && s.zoom.value === view.zoom }, before)
    assert.equal(await ready.count(), 0, 'Back must not resurrect the viewed notification')
    await page.locator('.excalidraw').focus(); await page.keyboard.press('Alt+j')
    await page.waitForFunction(id => window.trial.api.getSceneElements().some(e => e.customData?.muraGenerationResult?.runId === id), jobId)
    await ready.waitFor({ state: 'hidden' })
    console.log('PASS Completion clears after a successful visit, not on running visits or failed saves; Back and Alt+J still work')
  }
  await page.getByRole('button', { name: 'Fit board', exact: true }).click()
  await waitForPaintedResult(jobId)
  await page.screenshot({ path: join(output, `${provider}-completed.png`) })
  if (process.argv.includes('--generation-editing')) {
    assert.equal(live, null, 'Editing checks must use the fixture, never a real provider')
    await require('./verify-generation-editing.cjs')(page, { noteId, imageId, generatorId, jobId })
    assert.equal((await require('node:fs/promises').readdir(jobRoot)).length, 1, 'Editing, copying and navigation must not start additional jobs')
    await page.screenshot({ path: join(output, 'generation-editing.png') })
    const before = await page.evaluate(() => window.trial.api.getSceneElements().filter(e => e.customData?.muraLink === 'generation').map(e => [e.id, e.startBinding?.elementId, e.endBinding?.elementId]))
    await close(); await launch(profile)
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('mura-last-image-edit')).workflow.graph.prompt.inputs.seed), 43, 'Last editing settings must survive restart')
    assert.deepEqual(await page.evaluate(() => window.trial.api.getSceneElements().filter(e => e.customData?.muraLink === 'generation').map(e => [e.id, e.startBinding?.elementId, e.endBinding?.elementId])), before)
    await close(); console.log('PASS Editing setup and reordered wires persist through restart'); return
  }
  if (quiet) {
    await page.locator('.generation-results').waitFor()
    assert.equal(new Set(generated.map(e => e.y)).size, 1, 'A batch must form one aligned strip')
    for (const image of generated) assert.equal(board.assets[image.fileId].hash, asset.hash, 'Every original output is saved byte-for-byte')
    await page.keyboard.press('Alt+ArrowLeft')
    await page.waitForFunction(() => document.querySelector('[role=tab][aria-selected=true]')?.textContent === 'Second')
    await page.waitForFunction(view => { const state = window.trial.api.getAppState(); return Math.abs(state.scrollX - view.scrollX) < .001 && Math.abs(state.scrollY - view.scrollY) < .001 && state.zoom.value === view.zoom }, otherView)
    await app.evaluate(({ ipcMain }) => {
      globalThis.originalSaveHandler = ipcMain._invokeHandlers.get('mura:save-project')
      ipcMain.removeHandler('mura:save-project')
      ipcMain.handle('mura:save-project', () => { throw new Error('Fixture save denied') })
    })
    await setView({ ...otherView, scrollX: 1240 })
    await page.keyboard.press('Alt+j')
    await page.getByRole('alert').filter({ hasText: 'Fixture save denied' }).waitFor()
    assert.equal(await page.getByRole('tab', { name: 'Second', exact: true }).getAttribute('aria-selected'), 'true', 'A failed save must keep the current board')
    await page.waitForFunction(() => !document.querySelector('[role=tab][aria-selected=true]').disabled)
    await app.evaluate(({ ipcMain }) => {
      ipcMain.removeHandler('mura:save-project'); ipcMain.handle('mura:save-project', globalThis.originalSaveHandler)
    })
    await page.getByRole('button', { name: 'Close board: Main board', exact: true }).click()
    await page.getByRole('tab', { name: 'Main board', exact: true }).waitFor({ state: 'hidden' })
    await page.locator('.excalidraw').focus(); await page.keyboard.press('Alt+j')
    await page.locator('.generation-results').waitFor()
    await page.getByRole('tab', { name: 'Main board', exact: true }).waitFor()
    await page.getByRole('button', { name: 'Go to generation', exact: true }).waitFor({ state: 'hidden' })
    await page.waitForFunction(() => !document.querySelector('button[aria-label="Return to previous view"]').disabled)
    const sameView = await setView({ scrollX: -2400, scrollY: 900, zoom: .8 })
    await page.keyboard.press('Alt+j')
    await page.waitForFunction(() => window.trial.api.getAppState().scrollX !== -2400 && !document.querySelector('button[aria-label="Return to previous view"]').disabled)
    await page.keyboard.press('Alt+ArrowLeft')
    await page.waitForFunction(view => { const s = window.trial.api.getAppState(); return Math.abs(s.scrollX - view.scrollX) < .001 && Math.abs(s.scrollY - view.scrollY) < .001 && s.zoom.value === view.zoom }, sameView)
    await select(generatorId)
    const promptField = page.getByLabel('Additional prompt', { exact: true })
    await promptField.focus()
    await page.keyboard.press('Alt+j')
    assert.equal(await page.evaluate(() => window.trial.api.getAppState().scrollX), sameView.scrollX, 'Editing a field must not trigger navigation')
    await promptField.blur()
    await page.locator('.excalidraw').focus()
    await page.evaluate(() => window.trial.api.updateScene({ appState: { openDialog: { name: 'help' } } }))
    const help = page.getByRole('dialog')
    await help.waitFor()
    await help.locator('.Modal__content').focus()
    await page.keyboard.press('Alt+j')
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
    assert.equal(await page.evaluate(() => window.trial.api.getAppState().scrollX), sameView.scrollX, 'An editor dialog must block generation shortcuts')
    await page.keyboard.press('Escape')
    await help.waitFor({ state: 'detached' })
    const savedElements = await page.evaluate(() => window.trial.api.getSceneElements())
    await page.evaluate(() => {
      const api = window.trial.api
      let kept = false
      api.updateScene({ elements: api.getSceneElements().filter(e => !e.customData?.muraGenerationResult || !kept && (kept = true)), captureUpdate: 'NEVER' })
      api.history.clear()
    })
    await page.getByRole('button', { name: 'Go to generation', exact: true }).waitFor({ state: 'hidden' })
    await page.evaluate(() => {
      const api = window.trial.api
      api.updateScene({ elements: api.getSceneElements().filter(e => !e.customData?.muraGenerationResult), captureUpdate: 'IMMEDIATELY' })
    })
    await page.getByRole('button', { name: 'Go to generation', exact: true }).waitFor({ state: 'hidden' })
    assert.equal(await page.locator(`[data-generator-id="${generatorId}"]`).count(), 1, 'A surviving generator must not advertise deleted images')
    await page.locator('.excalidraw').focus()
    await page.keyboard.press('Control+z')
    await page.getByRole('button', { name: 'Go to generation', exact: true }).waitFor({ state: 'hidden' })
    await page.keyboard.press('Control+Shift+z')
    await page.getByRole('button', { name: 'Go to generation', exact: true }).waitFor({ state: 'hidden' })
    await page.evaluate(id => {
      const api = window.trial.api
      api.updateScene({ elements: api.getSceneElements().filter(e => e.id !== id && !e.customData?.muraGenerationResult) })
    }, generatorId)
    await page.waitForFunction(id => !window.trial.api.getSceneElements().some(e => e.id === id) && !document.querySelector('dialog[open], [role="dialog"][aria-modal="true"]'), generatorId)
    await page.getByRole('button', { name: 'Go to generation', exact: true }).waitFor({ state: 'hidden' })
    await page.locator('.excalidraw').focus()
    await page.keyboard.press('Alt+j')
    assert.equal(await page.getByRole('alert').filter({ hasText: /no longer on this board/ }).count(), 0)
    await page.getByRole('tab', { name: 'Second', exact: true }).click()
    await page.waitForFunction(() => window.trial.api.getSceneElements().length === 0)
    assert.equal(await page.getByRole('button', { name: 'Go to generation', exact: true }).count(), 0, 'Deleted images must stay unavailable after switching boards')
    await page.getByRole('tab', { name: 'Main board', exact: true }).click()
    await page.waitForFunction(() => window.trial.api.getSceneElements().length > 0)
    await page.evaluate(elements => {
      window.trial.api.updateScene({ elements, captureUpdate: 'NEVER' })
      window.trial.api.history.clear()
    }, savedElements)
    await page.getByRole('button', { name: 'Go to generation', exact: true }).waitFor({ state: 'hidden' })
    await page.getByRole('button', { name: 'Fit board', exact: true }).click()
    await select(null)
    await page.getByRole('button', { name: 'Image generation', exact: true }).click()
    const secondGenerator = await page.evaluate(original => window.trial.api.getSceneElements().find(e => e.customData?.muraGenerator && e.id !== original).id, generatorId)
    // Put the second node beside the strip to keep both pointer targets in view.
    await page.evaluate(id => {
      const api = window.trial.api, images = api.getSceneElements().filter(e => e.customData?.muraGenerationResult)
      api.updateScene({ elements: api.getSceneElements().map(e => e.id === id ? { ...e, x: Math.max(...images.map(e => e.x + e.width)) + 100, y: images[0].y, version: e.version + 1 } : e) })
    }, secondGenerator)
    await page.getByRole('button', { name: 'Fit board', exact: true }).click()
    const groupPort = await page.getByRole('button', { name: 'Connect all 4 result images', exact: true }).boundingBox()
    const targetNode = await page.locator(`[data-generator-id="${secondGenerator}"]`).boundingBox()
    await page.mouse.move(groupPort.x + groupPort.width / 2, groupPort.y + groupPort.height / 2); await page.mouse.down()
    await page.mouse.move(targetNode.x + targetNode.width / 2, targetNode.y + 4, { steps: 8 }); await page.mouse.up()
    await page.waitForFunction(id => window.trial.api.getSceneElements().filter(e => e.type === 'arrow' && e.endBinding?.elementId === id).length === 4, secondGenerator)
    await page.getByRole('button', { name: 'Expand to board', exact: true }).click()
    await page.locator('.generation-results').waitFor({ state: 'hidden' })
    assert.equal(await page.evaluate(() => window.trial.api.getSceneElements().filter(e => e.customData?.muraGenerationResult).length), 4)
    await page.locator('.excalidraw').focus()
    await page.keyboard.press('Control+z')
    await page.locator('.generation-results').waitFor()
    await page.keyboard.press('Control+Shift+z')
    await page.locator('.generation-results').waitFor({ state: 'hidden' })
    console.log('PASS Quiet completion, same/cross-board jump, closed tabs, exact return, save failures, deleted/restored targets stay read, editing guards, all-image connections and undo')
  }
  await writeFile(join(output, `${live ? 'live-' : 'fixture-'}${provider}-result.json`), JSON.stringify({ root, profile, project, job, hash: asset.hash }, null, 2))
  if (!live) {
    await select(generatorId)
    await page.getByRole('button', { name: 'Generate image', exact: true }).click()
    await page.waitForFunction(count => window.trial.api.getSceneElements().filter(e => e.customData?.muraGenerationResult).length === count, outputCount * 2)
    assert.equal(await page.evaluate(() => {
      const images = window.trial.api.getSceneElements().filter(e => e.customData?.muraGenerationResult)
      return images.every((a, index) => images.slice(index + 1).every(b => a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y))
    }), true, 'Repeated generation must not cover previous output')
    await page.waitForFunction(() => document.querySelector('[role=status]')?.textContent === 'Generated images added and saved')
    if (notifications) {
      const ready = page.getByRole('button', { name: 'Go to generation', exact: true })
      await ready.filter({ hasText: '1 image ready' }).waitFor()
      await ready.click(); await ready.waitFor({ state: 'hidden' })
      await page.getByRole('button', { name: 'Fit board', exact: true }).click()
    }
    console.log('PASS Reruns keep earlier results visible; renderer cannot substitute a native executable')
  }
  await close(); await launch(profile)
  assert.equal(await page.evaluate(id => window.trial.api.getSceneElements().filter(e => e.customData?.muraGenerationResult?.runId === id).length, jobId), outputCount)
  assert.equal(JSON.parse(await readFile(join(jobRoot, jobId, 'job.json'), 'utf8')).job.status, 'imported')
  if (notifications) {
    await select(generatorId)
    await page.locator('.generation-details').getByText('Added to board', { exact: true }).waitFor()
    assert.equal(await page.getByRole('button', { name: 'Go to generation', exact: true }).count(), 0, 'Viewed results must stay dismissed after restart')
    console.log('PASS Fresh jobs notify again; viewed completions stay dismissed after restart')
  }
  await waitForPaintedResult(jobId)
  console.log(`PASS ${live ? 'REAL' : 'Fixture'} ${provider}: connected inputs, board switching, original output hash, autosave, and duplicate-free restart`)
  await close()
}
run().catch(async error => {
  console.error(error); process.exitCode = 1
  if (page) {
    await page.screenshot({ path: join(output, 'failure.png') }).catch(() => {})
    console.log(await page.evaluate(() => ({ text: document.body.innerText.slice(-3000), selected: window.trial?.api.getAppState().selectedElementIds,
      elements: window.trial?.api.getSceneElements().map(e => ({ id: e.id, type: e.type, config: e.customData?.muraGenerator })) })).catch(() => null))
  }
}).finally(async () => {
  stopOwnedTestServer()
  if (app) await app.evaluate(({ app }) => app.exit()).catch(() => {})
  if (server) { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)) }
})
