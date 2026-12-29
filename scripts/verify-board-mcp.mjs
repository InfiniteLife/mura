import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtemp, mkdir, readFile, writeFile, unlink, rename } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { createConnection } from 'node:net'
import { _electron } from 'playwright'
import electron from 'electron'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { boardAddress } from '../src/main/boardMcp/address.ts'

const repo = resolve(import.meta.dirname, '..'), temp = await mkdtemp(join(tmpdir(), 'mura-board-mcp-'))
const profile = join(temp, 'profile'), root = join(temp, 'project'), board = randomUUID(), other = randomUUID()
const output = join(repo, 'output/playwright/board-mcp')
const path = join(root, 'boards', board + '.json')
const saved = async () => JSON.parse(await readFile(path, 'utf8'))
const json = (path, data) => writeFile(path, JSON.stringify(data))
for (const dir of [profile, join(root, 'boards'), join(root, 'assets'), output]) await mkdir(dir, { recursive: true })
await json(join(profile, 'last-project.json'), { root, boardId: board })
await json(join(root, 'project.json'), { format: 'mura-project', version: 1, id: randomUUID(), name: 'Sample', folders: [],
  boards: [{ id: board, name: 'Process', folderId: null }, { id: other, name: 'References', folderId: null }] })
for (const id of [board, other]) await json(join(root, 'boards', id + '.json'), {
  format: 'mura-board', version: 1, id, assets: {}, viewBackgroundColor: '#ffffff', elements: [],
})
const env = { ...process.env }
delete env.ELECTRON_RENDERER_URL
delete env.ELECTRON_RUN_AS_NODE
const client = new Client({ name: 'mura-verification', version: '1' })
const call = async (name, args = {}, expectedError) => {
  const result = await client.callTool({ name, arguments: args })
  const text = result.content[0].text
  if (expectedError) {
    assert(result.isError, text); assert.match(text, expectedError); return
  }
  assert(!result.isError, text)
  if (name === 'view_region') {
    const png = result.content[1]
    assert.equal(png.mimeType, 'image/png')
    return Buffer.from(png.data, 'base64')
  }
  return JSON.parse(text)
}
let app, page
async function launch() {
  app = await _electron.launch({ executablePath: electron, env, args: [repo, '--verify-board', '--user-data-dir=' + profile] })
  page = await app.firstWindow()
  page.setDefaultTimeout(12000)
  page.on('pageerror', error => console.error(error))
  await page.waitForFunction(() => window.trial?.api)
  assert(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().every(w => !w.isVisible())))
  await (await page.context().newCDPSession(page)).send('Emulation.setFocusEmulationEnabled', { enabled: true })
}
async function settings(mode, expected) {
  await page.getByRole('button', { name: 'Settings', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Settings', exact: true })
  await dialog.getByRole('tab', { name: 'Agents' }).click()
  const select = dialog.getByRole('combobox', { name: 'Agent access' })
  assert.equal(await select.inputValue(), expected)
  if (mode) await select.selectOption(mode)
  await dialog.getByRole('button', { name: 'Done' }).click()
  await dialog.waitFor({ state: 'hidden' })
}
async function undo(n, redo = false) {
  await page.locator('.excalidraw').focus()
  await page.keyboard.press(redo ? 'ControlOrMeta+Shift+z' : 'ControlOrMeta+z')
  await page.waitForFunction(n => window.trial.api.getSceneElements().length === n, n)
}
const camera = () => page.evaluate(() => {
  const { scrollX, scrollY, zoom } = window.trial.api.getAppState()
  return [scrollX, scrollY, zoom.value]
})

try {
  await client.connect(new StdioClientTransport({ command: process.execPath,
    args: [join(repo, 'scripts/mura-mcp.mjs')], env: { MURA_MCP_PROFILE: profile } }))
  const tools = (await client.listTools()).tools
  assert.deepEqual(tools.map(t => t.name).sort(), ['add_section', 'connect_items', 'list_boards', 'read_board', 'view_region'])
  assert.equal(tools.filter(t => t.annotations.readOnlyHint).length, 3)
  await call('list_boards', {}, /Settings/)
  await launch()
  const appendStatus = () => page.getByRole('button', { name: 'Agents: Read and append' }).waitFor()
  await appendStatus()
  await page.getByRole('button', { name: 'Agents: Read and append' }).click()
  const accessPanel = page.getByRole('tabpanel', { name: 'Agents' })
  assert.equal(await accessPanel.getByRole('combobox', { name: 'Agent access' }).inputValue(), 'append')
  await accessPanel.getByText(/may send board content to its AI provider/).waitFor()
  await accessPanel.getByRole('button', { name: 'Done' }).click()
  const descriptor = join(profile, 'board-mcp.json')
  const { pipe } = JSON.parse(await readFile(descriptor, 'utf8'))
  const unauthorized = createConnection(boardAddress(profile, pipe))
  unauthorized.write(JSON.stringify({ name: 'list_boards', args: {}, secret: 'invalid' }) + '\n')
  for await (const _chunk of unauthorized) assert.fail('Unauthenticated connection received data')
  const list = await call('list_boards')
  assert.equal(list.currentBoard, board)
  assert.equal(list.items.length, 2)
  assert.equal(list.access, 'append')
  assert(list.inbox)
  assert.equal((await call('read_board', { board: other })).total, 0)
  const step = { board, requestId: 'test-01', title: '01    Compare the surface passes', layout: 'flow',
    description: 'The first pass lost detail near the edge. Compare the two versions at the same scale before choosing a finish.',
    images: [{ file: 'initial.png', caption: 'First study' }, { file: 'final.png', caption: 'Revised edge' }] }
  const { inbox } = list
  await call('add_section', { ...step, board: other }, /Open the target/)
  await call('add_section', { ...step, images: [{ file: '../outside.png' }] }, /invalid/i)
  await call('add_section', step, /ENOENT/)
  console.log('PASS stdio startup, authentication and default read and append access')
  const before = await camera()
  const pngs = await page.evaluate(() => ['#437e85', '#ca985b'].map(color => {
    const canvas = document.createElement('canvas')
    canvas.width = 600; canvas.height = 400
    const ctx = canvas.getContext('2d')
    ctx.fillStyle = '#253034'; ctx.fillRect(0, 0, 600, 400)
    ctx.fillStyle = color; ctx.beginPath(); ctx.arc(300, 200, 128, 0, 2 * Math.PI); ctx.fill()
    return canvas.toDataURL().split(',')[1]
  }))
  for (const [i, img] of step.images.entries()) await writeFile(join(inbox, img.file), Buffer.from(pngs[i], 'base64'))
  const first = await call('add_section', step)
  assert.equal(first.saved, true); assert.equal(first.ids.length, 7)
  const scene = await saved(), [a, b] = scene.elements.filter(e => e.type === 'image')
  const arrow = scene.elements.find(e => e.type === 'arrow')
  assert.equal(arrow.startBinding.elementId, a.id); assert.equal(arrow.endBinding.elementId, b.id)
  assert(a.boundElements.some(e => e.id === arrow.id))
  assert.deepEqual(await readFile(join(root, 'assets', scene.assets[a.fileId].hash + '.png')), Buffer.from(pngs[0], 'base64'))
  assert.equal(a.customData.sourceWidth, 600)
  assert.equal(a.height / a.width, 2 / 3)
  const preview = await call('view_region', { board, batch: first.batch })
  assert(preview.readUInt32BE(16) <= 1280)
  await writeFile(join(output, 'section.png'), preview)
  const crop = await call('view_region', { board, region: { x: 240, y: 280, width: 80, height: 60 } })
  assert.equal(crop.readUInt32BE(16), 80); assert.equal(crop.readUInt32BE(20), 60)
  await writeFile(join(output, 'region.png'), crop)
  const pixel = await page.evaluate(async base64 => {
    const img = new Image()
    img.src = 'data:image/png;base64,' + base64
    await img.decode()
    const ctx = document.createElement('canvas').getContext('2d')
    ctx.drawImage(img, 0, 0)
    return Array.from(ctx.getImageData(40, 30, 1, 1).data)
  }, crop.toString('base64'))
  assert.deepEqual(pixel, [67, 126, 133, 255])
  const outline = await call('read_board', { board })
  assert.equal(outline.items.length, 1)
  assert.equal((await call('read_board', { board, search: 'initial' })).items[0].id, a.id)
  assert.deepEqual(before, await camera())
  await undo(0)
  await call('add_section', step, /undone/)
  await undo(7, true)
  assert.equal((await call('add_section', step)).repeated, true)
  await call('add_section', { ...step, title: 'Different' }, /already used/)
  const second = await call('add_section', { board, title: '02    Inspect in engine', after: first.ids[0], requestId: 'test-02' })
  const title = (await saved()).elements.find(e => e.id === second.ids[0])
  assert(title.y > a.y + a.height)
  const link = await call('connect_items', { board, from: b.id, to: title.id, requestId: 'link-01' })
  assert.equal(link.ids.length, 1)
  await undo(8)
  await undo(9, true)
  console.log('PASS original image bytes, preview pixels, camera, save, flow, arrow binding, undo and redo')
  await settings('append-any', 'append')
  assert.equal((await call('list_boards')).access, 'append-any')
  await call('add_section', { ...step, board: randomUUID() }, /Unknown board/)
  await call('connect_items', { board: other, requestId: 'no-link', from: a.id, to: b.id }, /Open the target/)
  const background = { ...step, board: other }
  const activeState = () => page.evaluate(() => {
    const api = window.trial.api, { selectedElementIds, scrollX, scrollY, zoom } = api.getAppState()
    return { selectedElementIds, scrollX, scrollY, zoom, elements: api.getSceneElements(), files: Object.keys(api.getFiles()) }
  })
  await page.evaluate(id => window.trial.api.updateScene({ appState: { selectedElementIds: { [id]: true } }, captureUpdate: 'NEVER' }), a.id)
  await page.waitForFunction(id => window.trial.api.getAppState().selectedElementIds[id], a.id)
  const priorState = await activeState()
  const created = await call('add_section', background)
  assert.equal(created.repeated, false)
  assert.equal(created.saved, true)
  assert.equal(created.ids.length, 7)
  assert.deepEqual(await call('add_section', background), { ...created, repeated: true })
  await call('add_section', { ...background, title: 'Changed' }, /already used/)
  const anchored = { board: other, title: 'Appended below heading', requestId: 'extra', after: created.ids[0] }
  await call('add_section', { ...anchored, after: 'missing' }, /anchor/)
  await call('add_section', anchored)
  const target = JSON.parse(await readFile(join(root, 'boards', other + '.json'), 'utf8'))
  assert.equal(target.elements.length, 8)
  const [heading, ...body] = target.elements
  assert(heading.groupIds[0] && body.slice(0, -1).every(e => e.groupIds[0] === heading.groupIds[0]))
  assert(target.elements.at(-1).y > target.elements[2].y + target.elements[2].height)
  const addedImage = target.elements.find(e => e.type === 'image')
  assert.deepEqual(await readFile(join(root, 'assets', target.assets[addedImage.fileId].hash + '.png')), Buffer.from(pngs[0], 'base64'))
  assert.equal((await call('read_board', { board: other, batch: created.batch })).total, 7)
  await call('view_region', { board: other, batch: created.batch })
  assert.equal((await call('list_boards')).currentBoard, board)
  assert.deepEqual(await activeState(), priorState)
  await undo(8)
  await undo(9, true)
  await page.getByRole('button', { name: 'References', exact: true }).click()
  await page.waitForFunction(() => window.trial.api.getSceneElements().length === 8)
  assert.deepEqual(await page.evaluate(() => window.trial.api.getSceneElements().map(e => e.id)), target.elements.map(e => e.id))
  assert.equal((await call('add_section', step)).repeated, true)
  assert.equal((await call('read_board', { board, mode: 'items' })).total, 9)
  await call('view_region', { board, ids: [a.id] })
  assert.equal((await call('list_boards')).currentBoard, other)
  console.log('PASS opt-in background sections, images, grouping, anchor and retry; active scene, camera, selection and undo preserved')
  await settings('off', 'append-any')
  await assert.rejects(readFile(descriptor), { code: 'ENOENT' })
  await call('list_boards', {}, /Settings/)
  await app.close(); app = null
  await launch()
  await settings(null, 'off')
  await call('list_boards', {}, /Settings/)
  await settings('read', 'off')
  await page.getByRole('button', { name: 'Process', exact: true }).click()
  await page.waitForFunction(() => window.trial.api.getSceneElements().length === 9)
  await page.getByRole('button', { name: 'Agents: Read only' }).waitFor()
  const readOnly = await call('list_boards')
  assert.equal(readOnly.access, 'read')
  assert.equal(readOnly.inbox, undefined)
  await call('add_section', step, /Read-only/)
  await call('add_section', background, /Read-only/)
  await settings('append-any', 'read')
  await unlink(join(inbox, 'initial.png'))
  assert.deepEqual(await call('add_section', background), { ...created, repeated: true })
  assert.equal((await call('read_board', { board: other, mode: 'items' })).total, 8)
  await settings('append', 'append-any')
  await call('add_section', background, /Open the target/)
  assert.equal((await call('add_section', step)).repeated, true)
  assert.equal((await saved()).elements.length, 9)
  console.log('PASS inactive reads, Off across restart, Read only across tabs and retry without staged files')
  const retry = { board, title: '03    Save recovery', requestId: 'test-03' }
  const prior = await readFile(path)
  await writeFile(path, Buffer.concat([prior, Buffer.from('\n')]))
  await call('add_section', retry, /changed outside/)
  assert.equal(await page.evaluate(() => window.trial.api.getSceneElements().length), 9)
  await writeFile(path, prior)
  const recovery = join(root, '.mura-local')
  await rename(recovery, recovery + '-held')
  await writeFile(recovery, 'temporary blocker')
  try {
    await call('add_section', retry, /save was not confirmed/)
    assert.deepEqual(await readFile(path), prior)
  } finally {
    await unlink(recovery); await rename(recovery + '-held', recovery)
  }
  assert.equal((await call('add_section', retry)).repeated, true)
  assert.equal((await saved()).elements.length, 10)
  const copy = join(temp, 'Another')
  await mkdir(copy)
  await app.evaluate(({ dialog }, path) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] })
  }, copy)
  await settings('read', 'append')
  await page.getByRole('button', { name: 'Project menu' }).click()
  await page.getByRole('button', { name: 'Copy board as project...', exact: true }).click()
  await appendStatus()
  const next = await call('list_boards')
  assert.notEqual(next.projectId, list.projectId)
  assert.equal(next.access, 'append')
  await call('read_board', { board }, /Unknown board/)
  await app.evaluate(({ dialog }, path) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] })
  }, root)
  await page.getByRole('button', { name: 'Project menu' }).click()
  await page.getByRole('button', { name: 'Open project', exact: true }).click()
  await page.getByRole('button', { name: 'Agents: Read only' }).waitFor()
  assert.equal((await call('list_boards')).projectId, list.projectId)
  await call('add_section', step, /Read-only/)
  console.log('PASS stale board protection, failed save recovery and independent access per project')
} finally {
  await client.close()
  if (app) await app.close()
}
