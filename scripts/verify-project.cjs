// Real built-app persistence checks; generated media and temporary project/profile only.
const assert = require('node:assert/strict')
const { _electron } = require('playwright')
const { closeWindow } = require('./fixtures/close-window.cjs')
const { hiddenFrameArgs, enableHiddenFrames } = require('./fixtures/hidden-frames.cjs')
const { mkdtemp, mkdir, readFile, writeFile, stat, cp } = require('node:fs/promises')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const output = join(__dirname, '../output/playwright/project-saving')
const report = { checks: [], errors: [] }
let app, page
async function launch(profile) {
  const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE; delete env.ELECTRON_RENDERER_URL
  app = await _electron.launch({ executablePath: require('electron'), args: [join(__dirname, '..'), `--user-data-dir=${profile}`, '--verify-board', ...hiddenFrameArgs], env })
  page = await app.firstWindow(); page.setDefaultTimeout(10000)
  await enableHiddenFrames(page)
  page.on('pageerror', e => report.errors.push(e.message))
  await page.waitForFunction(() => window.trial)
}
async function choose(root, recovery = 0) {
  await app.evaluate(({ dialog }, { root, recovery }) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [root] })
    dialog.showMessageBox = async () => ({ response: recovery, checkboxChecked: false })
  }, { root, recovery })
}
async function openProject() {
  await page.getByRole('button', { name: 'Project menu' }).click()
  await page.getByRole('button', { name: 'Open project', exact: true }).click()
}
async function move(x) {
  await page.evaluate(x => {
    const api = window.trial.api
    api.updateScene({ elements: api.getSceneElements().map(e => ({ ...e, x, version: e.version + 1, versionNonce: e.versionNonce + 1 })) })
  }, x)
}
async function saved() { await page.getByRole('status').filter({ hasText: /^Saved$/ }).waitFor() }
const pass = name => { report.checks.push(name); console.log(`PASS ${name}`) }
async function checkDraft(temp, nonEmpty) {
  const profile = join(temp, 'draft-profile'), root = join(temp, 'First project')
  await mkdir(root); await launch(profile)
  await page.getByRole('button', { name: 'Add note', exact: true }).click()
  await page.waitForFunction(() => window.trial.api.getSceneElements().some(e => e.type === 'text'))
  const noteId = await page.evaluate(() => window.trial.api.getSceneElements().find(e => e.type === 'text').id)
  await app.evaluate(({ dialog }, { root, nonEmpty }) => {
    globalThis.prompts = []; globalThis.pickers = 0
    dialog.showMessageBox = async (_win, options) => {
      globalThis.prompts.push(options)
      return { response: globalThis.prompts.length === 1 ? options.cancelId : options.defaultId }
    }
    dialog.showOpenDialog = async () => {
      const attempt = ++globalThis.pickers
      return attempt === 1 ? { canceled: true, filePaths: [] }
        : { canceled: false, filePaths: [attempt === 2 ? nonEmpty : root] }
    }
  }, { root, nonEmpty })
  // Escape the prompt, cancel the folder picker, then try a nonempty folder.
  for (let attempt = 0; attempt < 3; attempt++) {
    await app.evaluate(async ({ BrowserWindow }, n) => {
      BrowserWindow.getAllWindows()[0].close()
      for (let i = 0; i < 200; i++) {
        if (globalThis.prompts.length > n && globalThis.pickers >= n) return
        await new Promise(resolve => setTimeout(resolve, 10))
      }
      throw Error('Expected the draft close prompt and requested folder picker')
    }, attempt)
    await page.waitForFunction(() => !document.querySelector('.save-button').disabled)
    assert.ok(await page.evaluate(id => window.trial.api.getSceneElements().some(e => e.id === id), noteId))
    assert.equal(await app.evaluate(() => globalThis.pickers), attempt)
  }
  await page.getByRole('alert').filter({ hasText: 'empty folder' }).waitFor()
  const prompts = await app.evaluate(() => globalThis.prompts)
  assert.equal(prompts.length, 3)
  for (const options of prompts) {
    assert.equal(options.buttons[options.cancelId], 'Keep open')
    assert.equal(options.buttons[options.defaultId], 'Save project...')
  }
  await closeWindow(app, page); app = null
  await launch(profile)
  await page.getByRole('tab', { name: 'Main board' }).waitFor()
  assert.ok(await page.evaluate(id => window.trial.api.getSceneElements().some(e => e.id === id), noteId))
  await closeWindow(app, page); app = null
  pass('Draft close keeps edits on escape, canceled picker or failed creation; Save reopens the original note')
  await launch(join(temp, 'switch-profile'))
  await page.getByRole('button', { name: 'Add note', exact: true }).click()
  const copy = join(temp, 'Before switching'); await mkdir(copy)
  await app.evaluate(({ dialog }, { copy, root }) => {
    dialog.showMessageBox = async (_win, options) => ({ response: options.defaultId })
    dialog.showOpenDialog = async (_win, options) => ({
      canceled: false, filePaths: [options.properties.includes('createDirectory') ? copy : root],
    })
  }, { copy, root })
  await page.getByRole('button', { name: 'Open existing project' }).click()
  await page.locator('.subtitle').filter({ hasText: 'First project' }).waitFor()
  const project = JSON.parse(await readFile(join(copy, 'project.json'), 'utf8'))
  const draft = JSON.parse(await readFile(join(copy, 'boards', project.boards[0].id + '.json'), 'utf8'))
  assert.ok(draft.elements.some(e => e.type === 'text'))
  assert.ok(await page.evaluate(id => window.trial.api.getSceneElements().some(e => e.id === id), noteId))
  await closeWindow(app, page); app = null
  pass('Open existing project saves the draft separately before switching when requested')
}
async function run() {
  await mkdir(output, { recursive: true })
  const temp = await mkdtemp(join(tmpdir(), 'mura-project-ui-')), profile = join(temp, 'profile'), root = join(temp, 'Project')
  await mkdir(root); await launch(profile)
  await page.getByRole('button', { name: 'Save project as...', exact: true }).waitFor()
  await page.evaluate(async () => {
    const canvas = document.createElement('canvas'); canvas.width = 64; canvas.height = 32
    const ctx = canvas.getContext('2d'); ctx.fillStyle = '#ff8040'; ctx.fillRect(0, 0, 64, 32)
    const blob = await new Promise(resolve => canvas.toBlob(resolve)), dataTransfer = new DataTransfer()
    dataTransfer.items.add(new File([blob], 'original.png', { type: 'image/png' }))
    document.querySelector('canvas.interactive').dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer, clientX: 400, clientY: 350 }))
  })
  await page.waitForFunction(() => window.trial.api.getSceneElements().length === 1)
  const originalFiles = await page.evaluate(() => window.trial.api.getFiles())
  await choose(root); await page.getByRole('button', { name: 'Save project as...', exact: true }).click(); await saved()
  const project = JSON.parse(await readFile(join(root, 'project.json'), 'utf8'))
  const boardPath = join(root, 'boards', `${project.boards[0].id}.json`)
  let board = JSON.parse(await readFile(boardPath, 'utf8'))
  assert.ok(!JSON.stringify(board).includes('data:image')); assert.equal(Object.keys(board.assets).length, 1)
  pass('Creates readable project files with separate copied original media')
  const stale = await page.evaluate(async () => {
    try { await window.desktop.saveProject('stale-token', window.trial.read()); return false } catch { return true }
  })
  assert.equal(stale, true)
  await move(300); await saved()
  board = JSON.parse(await readFile(boardPath, 'utf8')); assert.equal(board.elements[0].x, 300)
  const bytes = await readFile(boardPath, 'utf8'), modified = (await stat(boardPath)).mtimeMs
  await page.evaluate(() => window.trial.api.updateScene({ appState: { scrollX: 77, scrollY: 88, zoom: { value: 2 } } }))
  await page.waitForTimeout(1200); await saved()
  assert.equal(await readFile(boardPath, 'utf8'), bytes); assert.equal((await stat(boardPath)).mtimeMs, modified)
  pass('Autosaves edits; camera-only changes leave tracked board files untouched')
  await move(400)
  await page.keyboard.press('Control+s'); await saved()
  assert.equal(JSON.parse(await readFile(boardPath, 'utf8')).elements[0].x, 400)
  await move(450)
  await closeWindow(app, page); app = null
  await launch(profile)
  assert.equal(await page.evaluate(() => window.trial.api.getSceneElements()[0].x), 450)
  assert.deepEqual(await page.evaluate(() => window.trial.api.getFiles()), originalFiles)
  assert.equal(await page.evaluate(() => window.trial.api.getAppState().scrollX), 77)
  pass('Ctrl+S and normal close flush pending edits; restart restores board, media and camera')
  const backup = await readFile(join(root, '.mura-local', `${project.boards[0].id}.previous.json`), 'utf8')
  await writeFile(boardPath, '{external damage')
  await move(500)
  await page.getByRole('alert').filter({ hasText: 'changed outside Mura' }).waitFor()
  await choose(root, 0)
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close())
  await page.waitForTimeout(200)
  assert.ok(!page.isClosed()); assert.equal(await readFile(boardPath, 'utf8'), '{external damage')
  pass('External edits are not overwritten; failed saves keep the window open')
  const rescue = join(temp, 'Rescued'); await mkdir(rescue); await choose(rescue)
  await page.getByRole('button', { name: 'Project menu' }).click()
  await page.getByRole('button', { name: 'Copy board as project...', exact: true }).click(); await saved()
  assert.equal(await page.evaluate(() => window.trial.api.getSceneElements()[0].x), 500)
  const malformed = join(temp, 'Malformed'); await cp(rescue, malformed, { recursive: true })
  const malformedProject = JSON.parse(await readFile(join(malformed, 'project.json'), 'utf8'))
  const malformedId = malformedProject.boards[0].id, malformedPath = join(malformed, 'boards', `${malformedId}.json`)
  const valid = await readFile(malformedPath, 'utf8'), broken = JSON.parse(valid)
  await writeFile(join(malformed, '.mura-local', `${malformedId}.previous.json`), valid)
  broken.elements[0].boundElements = { bad: true }; await writeFile(malformedPath, JSON.stringify(broken))
  await choose(malformed, 0); await openProject()
  await page.getByRole('alert').filter({ hasText: 'boundElements' }).waitFor()
  assert.equal(await page.evaluate(() => window.trial.api.getSceneElements()[0].x), 500)
  await move(510); await saved(); await move(500); await saved()
  await choose(malformed, 1); await openProject()
  await page.getByRole('status').filter({ hasText: 'Project opened' }).waitFor()
  assert.equal(await page.evaluate(() => window.trial.api.getSceneElements()[0].x), 500)
  pass('Malformed scene structure offers recovery without replacing the current usable board on cancel')
  await choose(root, 1); await openProject()
  await page.getByRole('status').filter({ hasText: 'Project opened' }).waitFor()
  await page.waitForFunction(x => window.trial.api.getSceneElements()[0]?.x === x, JSON.parse(backup).elements[0].x)
  assert.equal(await page.evaluate(() => window.trial.api.getSceneElements()[0].x), JSON.parse(backup).elements[0].x)
  pass('Save-as rescues the live board; explicit recovery restores the previous valid version')
  const moved = join(temp, 'Moved'); await cp(rescue, moved, { recursive: true }); await choose(moved)
  await openProject()
  await page.locator('.subtitle').filter({ hasText: 'Rescued' }).waitFor()
  await page.waitForFunction(() => window.trial.api.getSceneElements()[0]?.x === 500)
  assert.equal(await page.evaluate(() => window.trial.api.getSceneElements()[0].x), 500)
  assert.deepEqual(await page.evaluate(() => window.trial.api.getFiles()), originalFiles)
  pass('Copied project reopens independently with originals intact')
  const oldSnapshot = await page.evaluate(async () => {
    const snapshot = window.trial.read()
    snapshot.elements = snapshot.elements.map(e => ({ ...e, x: 123 }))
    await new Promise((resolve, reject) => {
      const request = indexedDB.open('mura-excalidraw-trial', 1)
      request.onupgradeneeded = () => request.result.createObjectStore('snapshot')
      request.onerror = () => reject(request.error)
      request.onsuccess = () => {
        const db = request.result, tx = db.transaction('snapshot', 'readwrite')
        tx.objectStore('snapshot').put(snapshot, 'board')
        tx.oncomplete = () => { db.close(); resolve() }; tx.onabort = () => reject(tx.error)
      }
    })
    return snapshot
  })
  await page.getByRole('button', { name: 'Project menu' }).click()
  await page.getByRole('button', { name: 'Open old snapshot', exact: true }).click()
  await page.waitForFunction(() => window.trial.api.getSceneElements()[0]?.x === 123)
  const imported = join(temp, 'Imported snapshot'); await mkdir(imported); await choose(imported)
  await page.getByRole('button', { name: 'Save project as...', exact: true }).click(); await saved()
  const unchanged = await page.evaluate(() => new Promise((resolve, reject) => {
    const request = indexedDB.open('mura-excalidraw-trial', 1)
    request.onerror = () => reject(request.error)
    request.onsuccess = () => {
      const db = request.result, tx = db.transaction('snapshot', 'readonly'), get = tx.objectStore('snapshot').get('board')
      tx.oncomplete = () => { db.close(); resolve(get.result) }
    }
  }))
  assert.deepEqual(unchanged, oldSnapshot)
  pass('Explicit old-snapshot import creates a project without altering the original snapshot')
  assert.deepEqual(report.errors, [])
  await page.screenshot({ path: join(output, 'project.png') })
  await app.evaluate(({ BrowserWindow, dialog }) => {
    globalThis.closePrompts = 0
    dialog.showMessageBox = async () => ({ response: ++globalThis.closePrompts === 1 ? 0 : 1, checkboxChecked: false })
    BrowserWindow.getAllWindows()[0].webContents.forcefullyCrashRenderer()
  })
  await app.evaluate(async ({ BrowserWindow }) => {
    BrowserWindow.getAllWindows()[0].close()
    for (let i = 0; i < 50 && globalThis.closePrompts === 0; i++) await new Promise(resolve => setTimeout(resolve, 20))
    if (globalThis.closePrompts !== 1) throw new Error('Expected native close confirmation after renderer crash')
  })
  await closeWindow(app, page); app = null
  pass('Renderer crash allows Keep open or explicit Close anyway without trapping the window')
  await checkDraft(temp, rescue)
  report.ok = true
}
run().catch(async error => {
  console.error(error); report.failure = error.stack; process.exitCode = 1
  if (page && !page.isClosed()) await page.screenshot({ path: join(output, 'failure.png'), timeout: 2000 }).catch(() => {})
}).finally(async () => {
  // Test cleanup never prompts about an intentionally damaged fixture.
  if (app) await app.evaluate(({ app }) => app.exit()).catch(() => {})
  await writeFile(join(output, 'result.json'), JSON.stringify(report, null, 2))
})
