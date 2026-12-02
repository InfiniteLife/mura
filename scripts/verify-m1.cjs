// A bounded Electron interaction check. Run while npm run dev serves port 3001.
const assert = require('node:assert/strict')
const { _electron } = require('playwright')
const { mkdtemp, mkdir, writeFile } = require('node:fs/promises')
const { tmpdir } = require('node:os')
const { join } = require('node:path')

async function launch(profile) {
  const env = { ...process.env, ELECTRON_RENDERER_URL: 'http://127.0.0.1:3001/' }
  delete env.ELECTRON_RUN_AS_NODE
  const app = await _electron.launch({
    executablePath: require('electron'), args: [process.cwd(), `--user-data-dir=${profile}`], env,
    timeout: 20000,
  })
  const page = await app.firstWindow()
  page.setDefaultTimeout(10000)
  return { app, page }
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
  await mkdir('output/playwright', { recursive: true })
  const profile = await mkdtemp(join(tmpdir(), 'mura-m1-'))
  const report = { profile, checks: [] }
  let app
  try {
    let current = await launch(profile); app = current.app; let page = current.page
    await page.getByTestId('tools.note').waitFor()
    assert.equal(await page.evaluate(() => typeof window.require), 'undefined')
    assert.deepEqual(await page.evaluate(() => Object.keys(window.desktop)), ['getVersion'])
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

    await page.keyboard.press('Escape')
    await page.getByTestId('tools.note').click()
    await page.mouse.click(650, 450)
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
    await writeFile('output/playwright/m1-result.json', JSON.stringify(report, null, 2))
    console.log(JSON.stringify(report, null, 2))
  } finally { if (app) await app.close() }
})().catch(error => { console.error(error); process.exitCode = 1 })
