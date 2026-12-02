// Small repeatable switch check, not a board-size or frame-rate benchmark.
const { _electron } = require('playwright')
const { createHash, randomUUID } = require('node:crypto')
const { mkdtemp, mkdir, readdir, readFile, writeFile } = require('node:fs/promises')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const repo = join(__dirname, '..')
async function run() {
  const source = process.argv[2], label = process.argv[3] || 'current'
  if (!source) throw new Error('Pass a folder of PNG reference images and an output label.')
  const candidates = []
  for (const name of (await readdir(source)).filter(name => name.toLowerCase().endsWith('.png')).sort()) {
    const bytes = await readFile(join(source, name)); candidates.push({ bytes, name })
  }
  const images = candidates.sort((a, b) => b.bytes.length - a.bytes.length).slice(0, 8)
  if (images.length !== 8) throw new Error('This check uses eight unique PNGs, four per board.')
  const temp = await mkdtemp(join(tmpdir(), 'mura-switch-')), root = join(temp, 'Project'), profile = join(temp, 'profile')
  await mkdir(join(root, 'boards'), { recursive: true }); await mkdir(join(root, 'assets'))
  const ids = [randomUUID(), randomUUID()], specs = []
  const manifest = { format: 'mura-project', version: 1, id: randomUUID(), name: 'Switch check', boards: ids.map((id, index) => ({ id, name: `References ${index + 1}`, folderId: null })), folders: [] }
  await writeFile(join(root, 'project.json'), JSON.stringify(manifest))
  await mkdir(profile)
  await writeFile(join(profile, 'last-project.json'), JSON.stringify({ root, boardId: ids[0] }))
  const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE; delete env.ELECTRON_RENDERER_URL
  // Seed complete editor elements using the same public restore API as real boards.
  const app = await _electron.launch({ executablePath: require('electron'), args: [repo, `--user-data-dir=${profile}`, '--verify-board'], env })
  try {
    const page = await app.firstWindow({ timeout: 15000 })
    page.setDefaultTimeout(15000)
    // The project intentionally has no boards yet; choose an explicit disposable draft.
    await page.getByRole('button', { name: 'Start a blank unsaved board', exact: true }).click()
    await page.waitForFunction(() => window.trial)
    for (let index = 0; index < 2; index++) {
      const assets = {}, elements = []
      for (const [slot, image] of images.slice(index * 4, index * 4 + 4).entries()) {
        const hash = createHash('sha256').update(image.bytes).digest('hex')
        const width = image.bytes.readUInt32BE(16), height = image.bytes.readUInt32BE(20)
        await writeFile(join(root, 'assets', `${hash}.png`), image.bytes)
        assets[hash] = { hash, mimeType: 'image/png', created: 1 }
        elements.push({ id: randomUUID(), type: 'image', x: slot % 2 * 350 + 40, y: Math.floor(slot / 2) * 350 + 40,
          width: 300, height: 300 * height / width, fileId: hash, status: 'saved', scale: [1, 1],
          customData: { name: image.name, sourceWidth: width, sourceHeight: height, switchFixture: index } })
        specs.push({ board: index, bytes: image.bytes.length, width, height })
      }
      const restored = await page.evaluate(elements => window.trial.restoreElements(elements, null), elements)
      await writeFile(join(root, 'boards', `${ids[index]}.json`), JSON.stringify({ format: 'mura-board', version: 1, id: ids[index], elements: restored, assets, viewBackgroundColor: '#ffffff' }))
    }
    await app.evaluate(({ app }) => app.exit())
  } catch (error) { await app.evaluate(({ app }) => app.exit()).catch(() => {}); throw error }
  const measured = await _electron.launch({ executablePath: require('electron'), args: [repo, `--user-data-dir=${profile}`, '--verify-board'], env })
  const rows = []
  try {
    const page = await measured.firstWindow({ timeout: 15000 })
    page.setDefaultTimeout(15000)
    await page.waitForFunction(() => window.trial)
    await page.addInitScript(() => {
      window.loadedSwitchImages = new Map()
      window.switchImageLoads = 0
      const original = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src')
      Object.defineProperty(HTMLImageElement.prototype, 'src', { ...original, set(value) {
        original.set.call(this, value)
        if (value.startsWith('data:image/')) { window.loadedSwitchImages.set(value, this); window.switchImageLoads++ }
      } })
    })
    await page.reload()
    await page.waitForFunction(() => window.trial)
    for (const index of [1, 0, 1, 0, 1, 0]) {
      rows.push(await page.evaluate(async index => {
        const previous = window.trial.api, previousLoads = window.switchImageLoads, start = performance.now()
        ;[...document.querySelectorAll('[role=tab]')].find(tab => tab.textContent === `References ${index + 1}`).click()
        while (true) {
          const api = window.trial?.api, elements = api?.getSceneElements()
          if (elements?.length === 4 && elements.every(e => e.customData?.switchFixture === index) && elements.every(e => {
            const image = window.loadedSwitchImages.get(api.getFiles()[e.fileId]?.dataURL)
            return image?.complete && image.naturalWidth > 0
          })) break
          if (performance.now() - start > 15000) throw new Error('Board images did not become ready')
          await new Promise(resolve => requestAnimationFrame(resolve))
        }
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
        return { board: index, milliseconds: Math.round(performance.now() - start), reusedEditor: previous === window.trial.api, newImageLoads: window.switchImageLoads - previousLoads }
      }, index))
    }
    const result = { boundary: 'Tab click through matching scene, loaded image elements and two animation frames', specs, rows }
    await mkdir(join(repo, 'output/tab-switch'), { recursive: true })
    await writeFile(join(repo, 'output/tab-switch', `${label}.json`), JSON.stringify(result, null, 2))
    console.log(JSON.stringify(result, null, 2))
  } finally { await measured.evaluate(({ app }) => app.exit()).catch(() => {}) }
}
run().catch(error => { console.error(error); process.exitCode = 1 })
