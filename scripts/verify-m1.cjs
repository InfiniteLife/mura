// Checks the first (tldraw) version in a hidden window. Run after npm run build:legacy, with port 3001 free.
const assert = require('node:assert/strict')
const { _electron } = require('playwright')
const { mkdtemp, mkdir, writeFile } = require('node:fs/promises')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const { hiddenFrameArgs, enableHiddenFrames } = require('./fixtures/hidden-frames.cjs')

async function launch(profile) {
  const env = { ...process.env, ELECTRON_RENDERER_URL: 'http://127.0.0.1:3001/' }
  delete env.ELECTRON_RUN_AS_NODE
  const app = await _electron.launch({
    executablePath: require('electron'), args: [process.cwd(), '--verify-board', `--user-data-dir=${profile}`, ...hiddenFrameArgs], env,
    timeout: 20000,
  })
  const page = await app.firstWindow()
  page.setDefaultTimeout(10000)
  await enableHiddenFrames(page)
  const messages = []
  page.on('console', message => messages.push(message.text()))
  page.on('pageerror', error => console.error('Renderer:', error.message))
  return { app, page, messages }
}

async function stored(page) {
  return page.evaluate(async () => {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open('TLDRAW_DOCUMENT_v2mura/main-v1')
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    try {
      const tx = db.transaction(['records', 'assets', 'session_state'])
      const read = table => new Promise((resolve, reject) => {
        const request = tx.objectStore(table).getAll()
        request.onsuccess = () => resolve(request.result)
        request.onerror = () => reject(request.error)
      })
      const records = await read('records')
      const assets = await read('assets')
      const sessions = await read('session_state')
      const files = []
      for (const file of assets) {
        const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', await file.arrayBuffer()))]
          .map(value => value.toString(16).padStart(2, '0')).join('')
        const bitmap = await createImageBitmap(file)
        files.push({ name: file.name, hash, w: bitmap.width, h: bitmap.height })
        bitmap.close()
      }
      return { records, files, sessions }
    } finally { db.close() }
  })
}

async function dropImage(page, width, height, name, x, y) {
  return page.evaluate(async ({ width, height, name, x, y }) => {
    const canvas = document.createElement('canvas')
    canvas.width = width; canvas.height = height
    const ctx = canvas.getContext('2d')
    ctx.fillStyle = '#314d6b'; ctx.fillRect(0, 0, width, height)
    ctx.fillStyle = '#f0c778'; ctx.fillRect(width / 4, 0, width / 4, height)
    ctx.fillStyle = '#ffffff'; ctx.font = '48px sans-serif'; ctx.fillText(name, 20, 80)
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'))
    const file = new File([blob], name, { type: 'image/png' })
    const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', await file.arrayBuffer()))]
      .map(value => value.toString(16).padStart(2, '0')).join('')
    const dataTransfer = new DataTransfer(); dataTransfer.items.add(file)
    document.querySelector('[data-testid="canvas"]').dispatchEvent(
      new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer, clientX: x, clientY: y }))
    return { name, hash, w: width, h: height }
  }, { width, height, name, x, y })
}

;(async () => {
  const { resolveConfig } = await import('electron-vite')
  const { createServer } = await import('vite')
  const { config } = await resolveConfig({ mode: 'legacy' }, 'serve')
  const server = await createServer(config.renderer)
  await mkdir('output/playwright', { recursive: true })
  const profile = await mkdtemp(join(tmpdir(), 'mura-m1-'))
  const report = { profile, checks: [] }
  let app
  try {
    await server.listen()
    let current = await launch(profile); app = current.app; let page = current.page
    await page.getByTestId('tools.note').waitFor()
    assert.equal(await page.evaluate(() => typeof window.require), 'undefined')
    assert.ok(await page.evaluate(() => Object.values(window.desktop).flatMap(entry => typeof entry === 'function' ? entry : Object.values(entry)).every(entry => typeof entry === 'function')), 'The bridge exposes functions only')
    assert.equal(await page.evaluate(() => window.desktop.getVersion()), '0.1.0')
    const preferences = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.getLastWebPreferences())
    assert.equal(preferences.sandbox, true); assert.equal(preferences.contextIsolation, true)
    assert.equal(preferences.nodeIntegration, false)
    report.checks.push('sandbox, isolated renderer, narrow desktop bridge')

    const originals = []
    originals.push(await dropImage(page, 3840, 2160, 'landscape.png', 400, 300))
    await page.waitForTimeout(1200)
    let data = await stored(page)
    let shape = data.records.find(record => record.type === 'image' && record.typeName === 'shape')
    assert.equal(shape.props.w, 480); assert.equal(shape.props.h, 270)
    const bounds = await page.locator(`[data-shape-id="${shape.id}"]`).boundingBox()
    assert.ok(bounds)
    await page.mouse.move(bounds.x + bounds.width, bounds.y + bounds.height)
    await page.mouse.down()
    await page.mouse.move(bounds.x + bounds.width + 120, bounds.y + bounds.height + 67.5, { steps: 8 })
    await page.mouse.up()
    await page.waitForTimeout(1200)
    data = await stored(page)
    assert.ok(data.records.find(record => record.id === shape.id).props.w > shape.props.w)
    assert.deepEqual(data.files[0], originals[0])
    report.checks.push('ordinary image handle resize changed shape size, not original bytes')
    originals.push(await dropImage(page, 1200, 2400, 'portrait.png', 900, 300))
    originals.push(await dropImage(page, 200, 100, 'small.png', 400, 650))
    originals.push(await dropImage(page, 6000, 3000, 'high-resolution.png', 950, 650))
    await page.waitForTimeout(1500)
    data = await stored(page)
    for (const original of originals) {
      assert.deepEqual(data.files.find(file => file.name === original.name), original)
      const asset = data.records.find(record => record.typeName === 'asset' && record.props.name === original.name)
      assert.equal(asset.props.w, original.w); assert.equal(asset.props.h, original.h)
    }
    report.originals = originals
    report.checks.push('four image imports: sensible display size and exact original bytes/dimensions')

    // Catch the copied data in the page and paste it back, so the system clipboard stays as it was.
    await page.evaluate(() => { navigator.clipboard.write = async items => { window.copied = await (await items[0].getType('text/html')).text() } })
    await page.keyboard.press('Control+c')
    await page.waitForFunction(() => window.copied)
    await page.evaluate(() => {
      const clipboardData = new DataTransfer(); clipboardData.setData('text/html', window.copied)
      document.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true }))
    })
    await page.waitForTimeout(1200)
    data = await stored(page)
    assert.equal(data.records.filter(record => record.typeName === 'shape' && record.type === 'image').length, 5)
    assert.ok(!current.messages.some(message => message.includes('Could not inline asset')), 'Clipboard must embed the selected local asset')
    report.checks.push('editor image Ctrl+C / Ctrl+V duplicates the selected shape')

    await page.keyboard.press('Escape')
    await page.getByTestId('tools.note').click()
    await page.mouse.click(650, 450)
    await page.locator('[contenteditable="true"]').click()
    await page.keyboard.type('Mura restart check')
    await page.keyboard.press('Escape')
    await page.keyboard.press('Escape')
    await page.getByTestId('tools.hand').click()
    await page.mouse.move(700, 550); await page.mouse.down()
    await page.mouse.move(780, 610, { steps: 8 }); await page.mouse.up()
    await page.mouse.wheel(0, -100)
    await page.waitForTimeout(1200)
    const before = await stored(page)
    assert.ok(JSON.stringify(before.records).includes('Mura restart check'))
    await page.screenshot({ path: 'output/playwright/m1-board.png' })
    await app.close(); app = undefined

    current = await launch(profile); app = current.app; page = current.page
    await page.getByTestId('tools.note').waitFor()
    const after = await stored(page)
    assert.deepEqual(after.records, before.records)
    assert.deepEqual(after.files, before.files)
    assert.deepEqual(after.sessions.map(row => row.snapshot), before.sessions.map(row => row.snapshot))
    report.checks.push('normal restart retained document, original assets, and camera')
    await page.screenshot({ path: 'output/playwright/m1-reopened.png' })

    await page.getByTestId('tools.note').click()
    await page.mouse.click(700, 400)
    await page.locator('[contenteditable="true"]').click()
    await page.keyboard.type('Immediate close check')
    await page.keyboard.press('Escape')
    await app.close(); app = undefined
    current = await launch(profile); app = current.app; page = current.page
    await page.getByTestId('tools.note').waitFor()
    assert.ok(JSON.stringify((await stored(page)).records).includes('Immediate close check'))
    const drawn = await page.locator('[data-shape-type="image"] img').count()
    const immediate = await dropImage(page, 640, 480, 'immediate.png', 300, 300)
    // A picture is drawn once its file is stored and linked to it.
    await page.waitForFunction(count => document.querySelectorAll('[data-shape-type="image"] img').length > count, drawn)
    await app.close(); app = undefined
    current = await launch(profile); app = current.app; page = current.page
    await page.getByTestId('tools.note').waitFor()
    data = await stored(page)
    assert.deepEqual(data.files.find(file => file.name === immediate.name), immediate)
    assert.ok(data.records.find(record => record.typeName === 'asset' && record.props.name === immediate.name).props.src, 'The picture stays linked to its file')
    report.checks.push('normal close immediately after note edit and completed image import retained latest work')

    // Closing earlier leaves the picture without its file. The next start must not keep waiting for it.
    const pictures = await page.locator('[data-shape-type="image"]').count()
    await dropImage(page, 640, 480, 'interrupted.png', 300, 300)
    await page.waitForFunction(count => document.querySelectorAll('[data-shape-type="image"]').length > count, pictures)
    await app.close(); app = undefined
    current = await launch(profile); app = current.app; page = current.page
    await page.getByTestId('tools.note').waitFor()
    await page.waitForFunction(count => document.querySelectorAll('[data-shape-type="image"]').length > count, pictures)
    assert.equal(await page.getByRole('status').filter({ hasText: 'image import' }).count(), 0)
    report.checks.push('import interrupted by closing does not bring the keep-open warning back')

    // Hold one asset-write acknowledgement so an in-progress import can be inspected.
    await page.evaluate(() => {
      const put = IDBObjectStore.prototype.put
      IDBObjectStore.prototype.put = function (...args) {
        const request = put.apply(this, args)
        if (this.name === 'assets') {
          IDBObjectStore.prototype.put = put
          request.addEventListener('success', event => {
            event.stopImmediatePropagation()
            window.releaseTestAsset = () => request.dispatchEvent(new Event('success'))
          }, { once: true })
        }
        return request
      }
    })
    await dropImage(page, 320, 240, 'pending.png', 400, 300)
    await page.getByRole('status').filter({ hasText: 'image import' }).waitFor()
    await page.waitForFunction(() => window.releaseTestAsset)
    await page.evaluate(() => window.releaseTestAsset())
    await page.getByRole('status').filter({ hasText: 'image import' }).waitFor({ state: 'hidden' })
    await page.waitForTimeout(1200)
    report.checks.push('in-progress asset import has a visible keep-open warning until storage acknowledges it')

    const safe = await stored(page)
    for (const [name, type, message] of [
      ['broken.png', 'image/png', 'Upload failed'],
      ['unsupported.psd', 'image/vnd.adobe.photoshop', 'File type is not allowed'],
    ]) {
      await page.evaluate(({ name, type }) => {
        const dataTransfer = new DataTransfer()
        dataTransfer.items.add(new File(['not an image'], name, { type }))
        document.querySelector('[data-testid="canvas"]').dispatchEvent(
          new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer, clientX: 300, clientY: 300 }))
      }, { name, type })
      await page.getByText(message, { exact: true }).waitFor()
    }
    assert.deepEqual((await stored(page)).records, safe.records)
    report.checks.push('corrupt PNG and unsupported PSD show errors without discarding the board')

    const failedWrite = page.waitForEvent('dialog')
    await page.evaluate(() => {
      const put = IDBObjectStore.prototype.put
      IDBObjectStore.prototype.put = function (...args) {
        if (this.name === 'records') throw new DOMException('Verification: storage denied', 'QuotaExceededError')
        return put.apply(this, args)
      }
    })
    await page.getByTestId('tools.note').click()
    await page.mouse.click(600, 300)
    await page.locator('[contenteditable="true"]').click()
    await page.keyboard.type('Denied write')
    const warning = await failedWrite
    assert.match(warning.message(), /could not save changes/i)
    report.writeError = warning.message()
    await warning.accept()
    await page.waitForEvent('load')
    await page.getByTestId('tools.note').waitFor()
    assert.deepEqual((await stored(page)).records, safe.records)
    report.checks.push('denied write shows an alert; SDK reload restores the previous saved board')

    await page.addInitScript(() => {
      IDBFactory.prototype.open = function () {
        throw new DOMException('Verification: storage access denied', 'SecurityError')
      }
    })
    await page.reload()
    await page.getByRole('alert').filter({ hasText: 'The board could not be opened safely' }).waitFor()
    await page.screenshot({ path: 'output/playwright/m1-storage-error.png' })
    await app.close(); app = undefined
    current = await launch(profile); app = current.app; page = current.page
    await page.getByTestId('tools.note').waitFor()
    assert.deepEqual((await stored(page)).records, safe.records)
    report.checks.push('denied database open shows an error view; restart retains the saved board')

    await page.evaluate(() => { window.open('https://example.com/'); window.location.href = 'https://example.com/' })
    await page.waitForTimeout(100)
    assert.equal(page.url(), 'http://127.0.0.1:3001/')
    assert.equal(app.windows().length, 1)
    report.checks.push('external navigation and extra windows are blocked')
    await writeFile('output/playwright/m1-result.json', JSON.stringify(report, null, 2))
    console.log(JSON.stringify(report, null, 2))
  } finally {
    if (app) {
      await app.windows()[0]?.evaluate(() => window.releaseTestAsset?.()).catch(() => {})
      await app.close()
    }
    await server.close()
  }
})().catch(error => { console.error(error); process.exitCode = 1 })
