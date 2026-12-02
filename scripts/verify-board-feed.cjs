const assert = require('node:assert/strict')
const { mkdtemp, mkdir, readFile, rename, writeFile } = require('node:fs/promises')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const { _electron } = require('playwright')

async function verify() {
  const root = join(__dirname, '..'), temp = await mkdtemp(join(tmpdir(), 'mura-feed-'))
  const project = join(temp, 'project'), mail = join(temp, 'progress.json')
  await mkdir(project)
  const env = { ...process.env }
  delete env.ELECTRON_RENDERER_URL
  delete env.ELECTRON_RUN_AS_NODE
  const app = await _electron.launch({ executablePath: require('electron'), env,
    args: [root, '--verify-board', '--user-data-dir=' + join(temp, 'profile'), '--board-feed=' + mail] })
  try {
    const page = await app.firstWindow()
    await page.waitForFunction(() => window.trial?.api)
    assert(await app.evaluate(({ BrowserWindow, dialog }, path) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] })
      return BrowserWindow.getAllWindows().every(w => !w.isVisible())
    }, project))
    await (await page.context().newCDPSession(page)).send('Emulation.setFocusEmulationEnabled', { enabled: true })
    await page.getByRole('button', { name: 'Save project as...', exact: true }).click()
    await page.getByRole('status').filter({ hasText: /^Saved$/ }).waitFor()
    const manifest = JSON.parse(await readFile(join(project, 'project.json')))
    const board = manifest.boards[0].id
    const post = async (id, items) => {
      await writeFile(mail + '.tmp', JSON.stringify({ project: manifest.id, board, id, items }))
      await rename(mail + '.tmp', mail)
    }
    const png = await page.evaluate(() => document.createElement('canvas').toDataURL().split(',')[1])
    const label = { x: 0, y: 0, text: 'Start' }
    const count = n => page.waitForFunction(n => window.trial.api.getSceneElements().length === n, n)
    await post('first', [label])
    await count(1)
    await post('second', [{ ...label, text: 'Result', y: 50 }, { png, x: 0, y: 85, width: 100 }])
    await count(3)
    await page.locator('.excalidraw').focus()
    await page.keyboard.press('Control+z')
    await count(1)
    await page.keyboard.press('Control+Shift+z')
    await count(3)
    await post('second', [label])
    await page.waitForTimeout(2500)
    const saved = JSON.parse(await readFile(join(project, 'boards', board + '.json')))
    assert.deepEqual(saved.elements.map(e => e.customData.muraFeedBatch), ['first', 'second', 'second'])
    const image = saved.elements[2]
    assert.equal(image.height, 50)
    assert.deepEqual(await readFile(join(project, 'assets', saved.assets[image.fileId].hash + '.png')), Buffer.from(png, 'base64'))
    console.log('PASS live append, batch undo/redo, replay suppression and saved original bytes.')
  } finally { await app.close() }
}
verify().catch(e => { console.error(e); process.exitCode = 1 })
