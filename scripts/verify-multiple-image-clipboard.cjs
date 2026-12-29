// Disposable images/profile. Native clipboard calls are intercepted unless --native is requested.
const assert = require('node:assert/strict')
const { _electron } = require('playwright')
const { mkdtemp, readFile } = require('node:fs/promises')
const { tmpdir } = require('node:os')
const { basename, join } = require('node:path')
const { fileURLToPath } = require('node:url')
const { execFileSync } = require('node:child_process')
let app, page
const native = process.argv.includes('--native')
const count = 4
async function run() {
  const profile = await mkdtemp(join(tmpdir(), 'mura-multi-copy-'))
  const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE; delete env.ELECTRON_RENDERER_URL
  app = await _electron.launch({ executablePath: require('electron'), args: [process.env.MURA_CHECK_APP_ROOT || join(__dirname, '..'), `--user-data-dir=${profile}`, '--verify-board'], env })
  page = await app.firstWindow(); page.setDefaultTimeout(10000)
  await page.waitForFunction(() => window.trial)
  if (process.argv.includes('--inspect')) {
    console.log(JSON.stringify(await app.evaluate(async ({ clipboard }) => {
      const result = []
      for (const item of await clipboard.read()) {
        const entry = { types: item.types }
        if (item.types.includes('text/uri-list')) entry.uris = await (await item.getType('text/uri-list')).text()
        for (const type of item.types.filter(type => type.startsWith('web ') && type.includes('mura'))) {
          const scene = JSON.parse(await (await item.getType(type)).text())
          entry.images = scene.elements?.map(e => ({ id: e.id, name: e.customData?.name, fileId: e.fileId }))
        }
        result.push(entry)
      }
      return result
    }), null, 2))
    return
  }
  await app.evaluate(async ({ clipboard, ClipboardItem, BrowserWindow }, native) => {
    globalThis.testClipboard = { native, write: clipboard.write.bind(clipboard), read: clipboard.read.bind(clipboard), items: [] }
    if (native) {
      // Read every flavor eagerly before touching the OS clipboard; abort if any cannot be preserved.
      globalThis.testClipboard.previous = []
      for (const item of await clipboard.read()) {
        const data = {}
        for (const type of item.types) data[type] = await item.getType(type)
        if (item.types.length) globalThis.testClipboard.previous.push(new ClipboardItem(data))
      }
    } else clipboard.read = async () => globalThis.testClipboard.items
    clipboard.write = async items => {
      if (!native && !globalThis.testClipboard.testedDelay) {
        globalThis.testClipboard.testedDelay = true
        await BrowserWindow.getAllWindows()[0].webContents.executeJavaScript('window.copyPending = true')
        await new Promise(resolve => { globalThis.testClipboard.release = resolve })
      }
      if (native) {
        await globalThis.testClipboard.write(items)
        const actual = (await globalThis.testClipboard.read()).find(item => item.types.includes('text/uri-list'))
        globalThis.testClipboard.ownedUris = actual && (await (await actual.getType('text/uri-list')).text()).trim()
      }
      globalThis.testClipboard.items = items
      await BrowserWindow.getAllWindows()[0].webContents.executeJavaScript('window.clipboardType = "files"')
    }
  }, native)
  await page.evaluate(count => {
    window.clipboardType = null
    Object.defineProperty(navigator.clipboard, 'write', { configurable: true, value: async () => { window.clipboardType = 'image/png' } })
    Object.defineProperty(navigator.clipboard, 'writeText', { configurable: true, value: async text => { window.clipboardType = 'text/plain'; window.oldCopy = text } })
    const api = window.trial.api, images = [], files = []
    for (let i = 0; i < count; i++) {
      const c = document.createElement('canvas'); c.width = 120 + i * 10; c.height = 80 + i * 10
      const ctx = c.getContext('2d'); ctx.fillStyle = ['#fc6471', '#396d93', '#f1c876', '#7ac2a3'][i]; ctx.fillRect(0, 0, c.width, c.height)
      const mimeType = i === 1 ? 'image/jpeg' : 'image/png', id = `file-${i}`
      files.push({ id, dataURL: c.toDataURL(mimeType), mimeType, created: 1 })
      // Tall references between two thumbnails are still part of the same row.
      const height = i === 1 || i === 2 ? 240 : 80
      images.push({ id: `image-${i}`, type: 'image', x: 320 + i * 160, y: 180, width: 120, height, angle: i / 10, fileId: id, scale: [1, 1], status: 'saved', customData: { name: i === 1 ? '../CON.jpg' : 'Study.png', sourceWidth: c.width, sourceHeight: c.height } })
    }
    api.addFiles(files)
    api.updateScene({ elements: window.trial.restoreElements(images, null), appState: { selectedElementIds: {} }, captureUpdate: 'NEVER' })
    api.history.clear(); document.querySelector('.excalidraw').focus()
  }, count)
  const renamePoint = await page.evaluate(() => {
    const api = window.trial.api, e = api.getSceneElements()[3], s = api.getAppState()
    return { x: s.offsetLeft + (e.x + e.width / 2 + s.scrollX) * s.zoom.value, y: s.offsetTop + (e.y + e.height / 2 + s.scrollY) * s.zoom.value }
  })
  await page.mouse.click(renamePoint.x, renamePoint.y); await page.keyboard.press('F2')
  await page.getByRole('textbox', { name: 'Image name', exact: true }).fill('Renamed study.png')
  await page.getByRole('button', { name: 'Details', exact: true }).click()
  await page.waitForFunction(() => window.trial.api.getSceneElements()[3].customData.name === 'Renamed study.png')
  await page.evaluate(() => window.trial.api.updateScene({ appState: { selectedElementIds: {} }, captureUpdate: 'NEVER' }))
  await page.waitForFunction(() => Object.keys(window.trial.api.getAppState().selectedElementIds).length === 0)
  const modifier = process.argv.includes('--shift') ? 'Shift' : 'ControlOrMeta'
  const clicks = modifier === 'Shift' ? [0, count - 1] : Array.from({ length: count }, (_, i) => i)
  for (const i of clicks) {
    const point = await page.evaluate(i => {
      const api = window.trial.api, e = api.getSceneElements()[i], s = api.getAppState()
      return { x: s.offsetLeft + (e.x + e.width / 2 + s.scrollX) * s.zoom.value, y: s.offsetTop + (e.y + e.height / 2 + s.scrollY) * s.zoom.value }
    }, i)
    const modified = modifier === 'ControlOrMeta' || i !== 0
    if (modified) await page.keyboard.down(modifier)
    await page.mouse.click(point.x, point.y)
    if (modified) await page.keyboard.up(modifier)
  }
  assert.equal(await page.evaluate(() => Object.values(window.trial.api.getAppState().selectedElementIds).filter(Boolean).length), count, `${modifier} selection must include all four images for copying`)
  await page.waitForFunction(count => Object.keys(window.trial.api.getAppState().selectedElementIds).length === count, count)
  const originals = await page.evaluate(() => window.trial.read())
  await page.keyboard.press('ControlOrMeta+c')
  if (!native) {
    await page.waitForFunction(() => window.copyPending)
    await page.evaluate(() => window.trial.api.updateScene({ appState: { selectedElementIds: { 'image-0': true } } }))
    await page.waitForFunction(() => Object.keys(window.trial.api.getAppState().selectedElementIds).length === 1)
    await page.keyboard.press('ControlOrMeta+c')
    await page.getByRole('status').filter({ hasText: 'Still copying images' }).waitFor()
    assert.equal(await page.evaluate(() => window.clipboardType), null)
    await app.evaluate(() => globalThis.testClipboard.release())
    console.log('PASS Pending image export visibly blocks another copy instead of letting an older operation overwrite a newer one')
  }
  await page.waitForFunction(() => window.clipboardType)
  assert.equal(await page.evaluate(() => window.clipboardType), 'files', 'Multi-image Ctrl+C must offer separate files, not JSON text')
  const copied = await app.evaluate(async ({ clipboard }) => {
    const items = await clipboard.read(), item = items.find(item => item.types.includes('text/uri-list'))
    if (!item) return { types: items.flatMap(item => item.types) }
    const data = {}
    for (const type of item.types.filter(type => type === 'text/uri-list' || type.startsWith('web '))) data[type] = await (await item.getType(type)).text()
    return { types: item.types, data }
  })
  assert.ok(copied.types.includes('text/uri-list')); assert.ok(!copied.types.includes('text/plain'))
  const paths = copied.data['text/uri-list'].trim().split(/\r?\n/).map(uri => fileURLToPath(uri))
  assert.equal(paths.length, count); assert.equal(new Set(paths).size, count)
  assert.deepEqual(paths.map(path => basename(path)), ['Study.png', 'Image-CON.jpg', 'Study (2).png', 'Renamed study.png'], 'Exports keep names edited in Mura, only sanitizing invalid names and disambiguating duplicates')
  if (native) {
    const dropList = process.platform === 'darwin'
      ? execFileSync('swift', ['-e', 'import AppKit\nlet files = NSPasteboard.general.readObjects(forClasses: [NSURL.self], options: [.urlReadingFileURLsOnly: true]) as? [URL] ?? []\nprint(files.map(\\.path).joined(separator: "\\n"))'], { encoding: 'utf8' }).trim().split('\n')
      : JSON.parse(execFileSync('powershell.exe', ['-NoProfile', '-STA', '-Command', 'Add-Type -AssemblyName System.Windows.Forms\n[System.Windows.Forms.Clipboard]::GetFileDropList() | ConvertTo-Json -Compress'], { encoding: 'utf8', windowsHide: true }))
    assert.deepEqual(dropList, paths, 'An independent system API must see a real multi-file clipboard list')
  }
  const files = []
  for (let i = 0; i < paths.length; i++) {
    const bytes = await readFile(paths[i]), original = originals.files[`file-${i}`]
    assert.deepEqual(bytes, Buffer.from(original.dataURL.split(',')[1], 'base64'))
    files.push({ name: paths[i].split(/[\\/]/).pop(), mimeType: original.mimeType, base64: bytes.toString('base64') })
  }
  console.log(`PASS ${native ? 'System clipboard' : 'Native clipboard item'} contains ${count} separate original files, with unique safe names and unchanged PNG/JPEG bytes`)
  // Feed the native clipboard formats/files through the same browser paste boundary.
  if (!native) await page.evaluate(data => {
    Object.defineProperty(navigator.clipboard, 'read', { configurable: true, value: async () => [new ClipboardItem(Object.fromEntries(Object.entries(data).filter(([type]) => type.startsWith('web ')).map(([type, value]) => [type, new Blob([value], { type: type.slice(4) })])))] })
  }, copied.data)
  const bounds = await page.locator('canvas.interactive').boundingBox()
  await page.mouse.move(bounds.x + bounds.width - 80, bounds.y + bounds.height - 100)
  if (native) await page.keyboard.press('ControlOrMeta+v')
  else await page.evaluate(files => {
    const transfer = new DataTransfer()
    for (const file of files) transfer.items.add(new File([Uint8Array.from(atob(file.base64), c => c.charCodeAt(0))], file.name, { type: file.mimeType }))
    document.querySelector('canvas.interactive').dispatchEvent(new ClipboardEvent('paste', { clipboardData: transfer, bubbles: true, cancelable: true }))
  }, files)
  await page.waitForFunction(count => window.trial.api.getSceneElements().length === count * 2, count)
  const pasted = await page.evaluate(count => window.trial.api.getSceneElements().slice(count), count)
  for (let i = 0; i < pasted.length; i++) {
    assert.notEqual(pasted[i].id, originals.elements[i].id)
    for (const key of ['width', 'height', 'angle', 'scale', 'customData', 'fileId']) assert.deepEqual(pasted[i][key], originals.elements[i][key])
    if (i) assert.equal(pasted[i].x - pasted[0].x, originals.elements[i].x - originals.elements[0].x)
  }
  await page.keyboard.press('ControlOrMeta+z')
  await page.waitForFunction(count => window.trial.api.getSceneElements().length === count, count)
  console.log('PASS Mura pastes independent images with layout/metadata preserved and one Undo step')
  const point = await page.evaluate(() => {
    const api = window.trial.api, image = api.getSceneElements()[0], state = api.getAppState()
    return { x: state.offsetLeft + (image.x + image.width / 2 + state.scrollX) * state.zoom.value, y: state.offsetTop + (image.y + image.height / 2 + state.scrollY) * state.zoom.value }
  })
  await page.mouse.click(point.x, point.y, { button: 'right' })
  await page.getByRole('menuitem', { name: 'Drawing actions...', exact: true }).click()
  await page.getByText('Paste', { exact: true }).click()
  await page.waitForFunction(count => window.trial.api.getSceneElements().length === count * 2, count)
  await page.keyboard.press('ControlOrMeta+z')
  await page.waitForFunction(count => window.trial.api.getSceneElements().length === count, count)
  console.log('PASS Native context-menu Paste supports the multi-file clipboard too')
  await page.evaluate(() => {
    const api = window.trial.api
    api.updateScene({ appState: { selectedElementIds: Object.fromEntries(api.getSceneElements().map(image => [image.id, true])) } })
    window.clipboardType = null
  })
  await page.waitForFunction(count => Object.keys(window.trial.api.getAppState().selectedElementIds).length === count, count)
  await page.mouse.click(point.x, point.y, { button: 'right' })
  await page.getByRole('menuitem', { name: 'Copy images as files', exact: true }).click()
  await page.waitForFunction(() => window.clipboardType === 'files')
  console.log('PASS Image context menu offers the same multi-file copy operation')
  await page.evaluate(() => {
    const api = window.trial.api, elements = api.getSceneElements()
    const note = window.trial.restoreElements([{ id: 'note', type: 'rectangle', x: 80, y: 80, width: 120, height: 80 }], null)[0]
    api.updateScene({ elements: [...elements, note], appState: { selectedElementIds: { [elements[0].id]: true, note: true } }, captureUpdate: 'NEVER' })
    window.clipboardType = null; document.querySelector('.excalidraw').focus()
  })
  await page.waitForFunction(() => window.trial.api.getAppState().selectedElementIds.note)
  await page.keyboard.press('ControlOrMeta+c')
  await page.waitForFunction(() => window.clipboardType === 'text/plain')
  assert.equal(await page.evaluate(() => JSON.parse(window.oldCopy).elements.length), 2)
  console.log('PASS Mixed image/drawing selections retain native board-copy semantics')
}
run().catch(error => { console.error(error); process.exitCode = 1 }).finally(async () => {
  if (!app) return
  const restored = await app.evaluate(async ({ clipboard }) => {
    const state = globalThis.testClipboard
    if (!state?.native || !state.previous) return
    const current = (await state.read()).find(item => item.types.includes('text/uri-list'))
    if (state.ownedUris && current && state.ownedUris === (await (await current.getType('text/uri-list')).text()).trim()) {
      if (state.previous.length) await state.write(state.previous)
      else clipboard.clear()
      return true
    }
    return false
  })
  if (native) console.log(restored ? 'PASS Previous clipboard contents restored' : 'Clipboard no longer contains the test files; left current contents untouched')
  const closed = page.waitForEvent('close')
  await app.evaluate(({ BrowserWindow, dialog }) => { dialog.showMessageBox = async () => ({ response: 1, checkboxChecked: false }); BrowserWindow.getAllWindows()[0].close() })
  await closed; await app.close()
})
