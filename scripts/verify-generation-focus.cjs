const assert = require('node:assert/strict')
const { randomUUID } = require('node:crypto')
const { readFile } = require('node:fs/promises')
const { join } = require('node:path')

module.exports = async (app, page, project) => {
  const button = name => page.getByRole('button', { name, exact: true })
  await (await page.context().newCDPSession(page)).send('Emulation.setFocusEmulationEnabled', { enabled: true })
  await app.evaluate(({ dialog }, root) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [root] }) }, project)
  await button('Save project as...').click()
  await page.getByRole('status').filter({ hasText: /^Saved$/ }).waitFor()
  const manifest = JSON.parse(await readFile(join(project, 'project.json'), 'utf8'))
  await button('Image generation').click()
  const generatorId = await page.locator('.generation-node').getAttribute('data-generator-id')
  const dataURL = await page.evaluate(() => {
    const canvas = document.createElement('canvas'); canvas.width = canvas.height = 32
    canvas.getContext('2d').fillRect(0, 0, 32, 32); return canvas.toDataURL()
  })
  const image = Buffer.from(dataURL.split(',')[1], 'base64'), outputId = randomUUID()
  await page.locator('input[type=file]').setInputFiles({ name: 'reference.png', mimeType: 'image/png', buffer: image })
  await button('Rename image').waitFor()
  const imageId = await page.evaluate(() => window.trial.api.getSceneElements().find(e => e.type === 'image').id)
  await button('Rename image').click()
  const name = page.getByRole('textbox', { name: 'Image name', exact: true })
  await name.fill('forest concept'); await name.evaluate(input => input.setSelectionRange(7, 14))
  const job = { id: randomUUID(), projectId: manifest.id, boardId: manifest.boards[0].id, generatorId,
    status: 'completed', provider: 'codex', prompt: 'Fixture', sourceIds: [], createdAt: Date.now(), message: 'Completed',
    outputs: [{ id: outputId, name: 'result.png', mimeType: 'image/png', bytes: image.length }] }

  // Deliver a finished Codex job through the same event as the real provider. Board saving stays real.
  await app.evaluate(({ ipcMain, BrowserWindow }, { job, dataURL }) => {
    const handle = (name, fn) => { ipcMain.removeHandler(name); ipcMain.handle(name, fn) }
    handle('mura:list-generations', () => [job])
    handle('mura:read-generation-output', () => ({ id: job.outputs[0].id, dataURL, mimeType: 'image/png', created: job.createdAt }))
    handle('mura:acknowledge-generation', () => { job.status = 'imported' })
    BrowserWindow.getAllWindows()[0].webContents.send('mura:generation-changed')
  }, { job, dataURL })
  await page.locator('.generation-node-status').filter({ hasText: /Done/ }).waitFor()
  const after = await page.evaluate(() => {
    const input = document.activeElement
    return { selection: Object.keys(window.trial.api.getAppState().selectedElementIds),
      editing: input?.labels?.[0]?.textContent.trim(), range: [input?.selectionStart, input?.selectionEnd], draft: input?.value }
  })
  assert.deepEqual(after, { selection: [imageId], editing: 'Image name', range: [7, 14], draft: 'forest concept' })
  const board = JSON.parse(await readFile(join(project, 'boards', job.boardId + '.json'), 'utf8'))
  assert.ok(board.elements.some(e => e.customData?.muraGenerationResult?.outputId === outputId))
  await page.keyboard.type('study'); await page.keyboard.press('Enter')
  await page.waitForFunction(id => window.trial.api.getSceneElements().some(e => e.id === id && e.customData?.name === 'forest study'), imageId)
  console.log('PASS A completed Codex fixture saves its output without stealing selection, keyboard focus, or an in-progress rename')
}
