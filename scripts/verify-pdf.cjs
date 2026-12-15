const assert = require('node:assert/strict')
const { _electron } = require('playwright')
const { closeWindow } = require('./fixtures/close-window.cjs')
const { enableHiddenFrames } = require('./fixtures/hidden-frames.cjs')
const { createHash } = require('node:crypto')
const { mkdtemp, mkdir, readFile, writeFile, rename, readdir } = require('node:fs/promises')
const { tmpdir } = require('node:os')
const { basename, join } = require('node:path')
const repo = join(__dirname, '..'), output = join(repo, 'output/playwright/pdf')
const checkClipboard = !process.argv.includes('--preserve-clipboard')
let app, page
async function launch(profile) {
  const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE; delete env.ELECTRON_RENDERER_URL
  app = await _electron.launch({ executablePath: require('electron'), args: [process.env.MURA_CHECK_APP_ROOT || repo, '--verify-board', '--user-data-dir=' + profile], env })
  page = await app.firstWindow(); page.setDefaultTimeout(12000)
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Emulation.setFocusEmulationEnabled', { enabled: true })
  page.on('pageerror', e => console.error('Renderer error:', e.message))
  page.on('console', e => { if (['error', 'warning'].includes(e.type())) console.error(e.type(), e.text()) })
  await page.waitForFunction(() => window.trial)
  assert.equal(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isVisible()), false)
}
async function close() {
  await closeWindow(app, page); app = null
}
async function fixture() {
  return Buffer.from(await app.evaluate(async ({ BrowserWindow }) => {
    const hidden = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true } })
    try {
      const html = '<style>@page{size:600px 780px;margin:0}body{margin:0;font:24px Georgia;color:#141414}section{position:relative;padding:40px;break-after:page}section:last-child{break-after:auto}svg{display:block}.ledger{position:absolute;top:680px;left:260px;font:12px/14px Arial;color:#2448aa}</style>' +
        '<section><h1>Reference Atlas</h1><p>Copy this passage.</p><svg width="220" height="80"><rect width="110" height="80" fill="#b65032"/><circle cx="150" cy="40" r="35" fill="#32816a"/></svg></section>' +
        '<section><h1>Plate two</h1><p>Hidden quartz sample</p></section><section><h1>Plate three</h1><p>Hidden quartz sample</p><canvas width="160" height="45"></canvas>' +
        '<div class="ledger"><div>FIELD UPPER</div><div>FIELD MIDDLE</div><div>FIELD LOWER</div></div></section>'
      await hidden.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html))
      await hidden.webContents.executeJavaScript("const c=document.querySelector('canvas').getContext('2d');c.fillStyle='#5533aa';c.fillRect(0,0,160,45);c.fillStyle='white';c.fillText('raster only',12,24)")
      return (await hidden.webContents.printToPDF({ printBackground: true, preferCSSPageSize: true })).toString('base64')
    } finally { hidden.destroy() }
  }), 'base64')
}
async function dialogs(folder) {
  await app.evaluate(({ dialog }, dir) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [dir] }) }, folder)
}
const board = () => page.getByRole('tab', { name: /^(Main board|Untitled board)$/ })
const reader = () => page.frameLocator('.pdf-tab-surface:not([hidden]) iframe')
async function openCard(index = 0) {
  // Switching from the reader restores the taller board toolbar. Wait for
  // Excalidraw to observe the resize before converting scene points to pixels.
  await page.waitForFunction(() => {
    const rect = document.querySelector('canvas.interactive')?.getBoundingClientRect(), s = window.trial?.api.getAppState()
    return rect && s && Math.abs(s.offsetTop - rect.top) < 1 && Math.abs(s.height - rect.height) < 1
  })
  const p = await page.evaluate(index => {
    const api = window.trial.api, el = api.getSceneElements().filter(e => e.customData?.muraPdf)[index], s = api.getAppState()
    return { x: s.offsetLeft + (el.x + el.width / 2 + s.scrollX) * s.zoom.value, y: s.offsetTop + (el.y + el.height / 2 + s.scrollY) * s.zoom.value }
  }, index)
  assert.equal(await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.matches('canvas.interactive'), p), true,
    'Card center is not on canvas: ' + JSON.stringify(await page.evaluate(({ x, y }) => [x, y, document.elementFromPoint(x, y)?.outerHTML.slice(0, 200)], p)))
  await page.mouse.dblclick(p.x, p.y)
  await reader().locator('.page[data-page-number="1"] canvas').waitFor()
}
async function drop(bytes, name, fraction = .78) {
  await page.locator('canvas.interactive').evaluate((canvas, { data, name, fraction }) => {
    const dt = new DataTransfer(), r = canvas.getBoundingClientRect()
    dt.items.add(new File([Uint8Array.from(atob(data), c => c.charCodeAt(0))], name, { type: 'application/pdf' }))
    canvas.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt, clientX: r.left + r.width * fraction, clientY: r.top + r.height * .65 }))
  }, { data: bytes.toString('base64'), name, fraction })
}
async function dropFromDisk(file, count) {
  const canvas = await page.locator('canvas.interactive').boundingBox()
  const at = { x: canvas.x + canvas.width * .78, y: canvas.y + canvas.height * .65 }
  const cdp = await page.context().newCDPSession(page)
  // A cross-origin thumbnail frame can be loaded but receive no paint ticks.
  const stallPaint = await page.addInitScript(() => {
    if (location.protocol === 'mura-reader:') window.requestAnimationFrame = () => 1
  })
  try {
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.setBackgroundThrottling(true))
    await page.evaluate(() => {
      window.addEventListener('drop', event => { window.pdfDiskDrop = event.isTrusted && event.dataTransfer.files[0]?.name }, { once: true, capture: true })
      // Hold the first real file read long enough to repeat the user's drop before it completes.
      const read = File.prototype.arrayBuffer, gate = Promise.withResolvers()
      window.resumePdfRead = gate.resolve
      File.prototype.arrayBuffer = async function () { File.prototype.arrayBuffer = read; await gate.promise; return read.call(this) }
    })
    const data = { files: [file], items: [], dragOperationsMask: 1 }
    for (let attempt = 0; attempt < 2; attempt++) {
      for (const type of ['dragEnter', 'dragOver', 'drop']) await cdp.send('Input.dispatchDragEvent', { type, ...at, data })
    }
    assert.equal(await page.evaluate(() => window.pdfDiskDrop), basename(file))
    await page.waitForFunction(name => document.querySelector('.save-status')?.textContent.includes(`Still importing "${name}"`),
      basename(file), { polling: 100, timeout: 5000 })
    await page.evaluate(() => window.resumePdfRead())
    await page.waitForFunction(n => window.trial.api.getSceneElements().filter(e => e.customData?.muraPdf).length === n,
      count, { polling: 100, timeout: 15000 })
  } finally {
    await page.evaluate(() => window.resumePdfRead?.())
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.setBackgroundThrottling(false))
    await stallPaint.dispose(); await cdp.detach()
  }
}
async function run() {
  const temp = await mkdtemp(join(tmpdir(), 'mura-pdf-check-')), profile = join(temp, 'profile')
  const root = join(temp, 'Original'), copy = join(temp, 'Portable'), moved = join(temp, 'Moved')
  await mkdir(root); await mkdir(copy); await mkdir(output, { recursive: true })
  await launch(profile)
  const bytes = await fixture(), name = 'Reference Atlas.pdf', file = join(temp, name)
  await writeFile(file, bytes); await writeFile(join(output, 'fixture.pdf'), bytes)
  await dropFromDisk(file, 1)
  // Keep the stalled-paint import check intact, then drive frames for reader captures.
  await enableHiddenFrames(page)
  const poster = await page.evaluate(() => {
    const api = window.trial.api, card = api.getSceneElements()[0]
    return api.getFiles()[card.fileId].dataURL.split(',')[1]
  })
  await writeFile(join(output, 'board-card.png'), Buffer.from(poster, 'base64'))
  await rename(file, join(temp, 'Source moved.pdf'))
  await openCard()
  const view = reader()
  const passage = view.locator('.textLayer span', { hasText: /^Copy this passage\.$/ })
  await passage.waitFor()
  assert.equal(await view.locator('#count').innerText(), '/ 3')
  assert.equal(await view.locator('body').evaluate(() => typeof window.desktop), 'undefined')
  await page.keyboard.press('Control+f')
  await view.getByRole('searchbox', { name: 'Find in document' }).waitFor()
  await page.keyboard.press('Escape')
  await page.screenshot({ path: join(output, 'reader.png') })
  const pixels = await view.locator('.page[data-page-number="1"] canvas').first().evaluate(c => {
    const a = c.getContext('2d').getImageData(0, 0, c.width, c.height).data
    let red = 0, green = 0, black = 0, white = 0
    for (let i = 0; i < a.length; i += 4) {
      if (Math.abs(a[i]-182)<3 && Math.abs(a[i+1]-80)<3 && Math.abs(a[i+2]-50)<3) red++
      if (Math.abs(a[i]-50)<3 && Math.abs(a[i+1]-129)<3 && Math.abs(a[i+2]-106)<3) green++
      if (a[i]<40 && a[i+1]<40 && a[i+2]<40) black++
      if (a[i]===255 && a[i+1]===255 && a[i+2]===255) white++
    }
    return { red, green, black, white }
  })
  assert.ok(Object.values(pixels).every(n => n > 100), JSON.stringify(pixels))
  const r = await passage.boundingBox()
  await page.mouse.move(r.x + 1, r.y + r.height / 2); await page.mouse.down()
  await page.mouse.move(r.x + r.width, r.y + r.height / 2, { steps: 12 }); await page.mouse.up()
  assert.equal(await passage.evaluate(() => String(getSelection())), 'Copy this passage.', 'pointer selection in the PDF text layer')
  if (checkClipboard) {
    await app.evaluate(({ clipboard }) => clipboard.writeText('Mura PDF clipboard check: not copied yet'))
    await page.keyboard.press('Control+c')
    for (let i = 0; i < 20 && await app.evaluate(({ clipboard }) => clipboard.readText()) !== 'Copy this passage.'; i++) await new Promise(r => setTimeout(r, 50))
    assert.equal(await app.evaluate(({ clipboard }) => clipboard.readText()), 'Copy this passage.')
    console.log('PASS Selected PDF text copied to the system clipboard')
  } else console.log('SKIP System clipboard (--preserve-clipboard)')
  await page.keyboard.press('Control+f')
  const query = view.getByRole('searchbox', { name: 'Find in document' })
  assert.equal(await query.evaluate(e => e === document.activeElement), true)
  await query.fill('quartz sample')
  await view.locator('#matches', { hasText: '1 of 2' }).waitFor()
  await view.locator('.page[data-page-number="2"] .highlight.selected').first().waitFor()
  await query.press('Enter'); await view.locator('#matches', { hasText: '2 of 2' }).waitFor()
  await view.locator('.page[data-page-number="3"] .highlight.selected').first().waitFor()
  await query.fill('raster only'); await view.locator('#matches', { hasText: 'No matches' }).waitFor()
  await query.press('Escape')
  await require('./fixtures/pdf-text-alignment.cjs')(app, page, view, output)
  const zoom = await view.locator('.page[data-page-number="3"]').evaluate(el => el.getBoundingClientRect().width)
  await view.getByRole('button', { name: 'Zoom in', exact: true }).click()
  assert.ok(await view.locator('.page[data-page-number="3"]').evaluate(el => el.getBoundingClientRect().width) > zoom)
  await board().click(); await openCard()
  assert.equal(await page.locator('.pdf-tab-surface').count(), 1)
  assert.equal(await reader().locator('#page').inputValue(), '3')
  await page.getByRole('button', { name: 'Close PDF: ' + name }).click()
  await dialogs(root); await page.getByRole('button', { name: 'Save project as...', exact: true }).click()
  await page.getByRole('tab', { name: 'Main board' }).waitFor()
  const hash = createHash('sha256').update(bytes).digest('hex')
  assert.deepEqual(await readFile(join(root, 'assets', hash + '.pdf')), bytes)
  const picked = join(temp, 'Picked.pdf'); await writeFile(picked, bytes)
  await page.getByRole('button', { name: 'Import options' }).click()
  const picker = page.waitForEvent('filechooser')
  await page.getByRole('menuitem', { name: 'PDF document...' }).click()
  await (await picker).setFiles(picked)
  await page.waitForFunction(() => window.trial.api.getSceneElements().filter(e => e.customData?.muraPdf).length === 2)
  await openCard(1); await page.getByRole('button', { name: 'Close PDF: Picked.pdf' }).click()
  const second = Buffer.concat([bytes, Buffer.from('\n%second document\n')]), secondHash = createHash('sha256').update(second).digest('hex')
  await drop(second, 'Second.pdf', .35)
  await page.waitForFunction(() => window.trial.api.getSceneElements().filter(e => e.customData?.muraPdf).length === 3)
  await openCard(); await board().click(); await openCard(2)
  assert.equal(await page.locator('.pdf-tab-surface').count(), 2)
  await page.getByRole('tab', { name: /PDF Reference Atlas.pdf/ }).click()
  assert.equal(await reader().locator('#name').textContent(), name)
  await page.getByRole('button', { name: 'Close PDF: Second.pdf' }).click()
  assert.equal(await reader().locator('#name').textContent(), name)
  await page.getByRole('button', { name: 'Close PDF: ' + name }).click()
  await drop(Buffer.from('%PDF-1.7 broken'), 'Broken.pdf')
  await page.getByRole('alert').filter({ hasText: /Could not open PDF/ }).waitFor()
  assert.equal(await page.evaluate(() => window.trial.api.getSceneElements().length), 3)
  await dialogs(copy); await page.getByRole('button', { name: 'Project menu' }).click()
  await page.getByRole('button', { name: 'Copy board as project...', exact: true }).click()
  await page.waitForFunction(() => document.querySelector('.project-switcher')?.textContent.includes('Portable'))
  const manifest = JSON.parse(await readFile(join(copy, 'project.json')))
  const saved = JSON.parse(await readFile(join(copy, 'boards', manifest.boards[0].id + '.json')))
  assert.equal(saved.version, 5); assert.equal(saved.elements.length, 3)
  assert.deepEqual((await readdir(join(copy, 'assets'))).filter(s => s.endsWith('.pdf')).sort(), [hash + '.pdf', secondHash + '.pdf'].sort())
  assert.deepEqual(await readFile(join(copy, 'assets', hash + '.pdf')), bytes)
  await close(); await rename(copy, moved)
  const next = join(temp, 'fresh-profile'); await launch(next); await dialogs(moved)
  await page.getByRole('button', { name: 'Project menu' }).click()
  await page.getByRole('button', { name: 'Open project', exact: true }).click()
  await board().filter({ hasText: 'Main board' }).waitFor()
  await openCard()
  await reader().locator('.textLayer span', { hasText: 'Copy this passage.' }).waitFor()
  await close()
  console.log('PASS: hidden import dropdown, drop, first-page preview, original bytes, multi-page rendering, text selection, Ctrl+F highlights, zoom, reusable tab/page position, bad input, draft save, portable copy, moved project and restart.')
}
run().catch(async e => {
  console.error(e); process.exitCode = 1
  if (page && !page.isClosed()) {
    console.error((await page.locator('body').innerText().catch(() => '')).slice(-1500))
    await page.screenshot({ path: join(output, 'failure.png') }).catch(() => {})
  }
}).finally(async () => { if (app) await app.evaluate(({ app }) => app.exit()).catch(() => {}) })
