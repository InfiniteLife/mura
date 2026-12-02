const assert = require('node:assert/strict')
const { createHash } = require('node:crypto')
const { mkdir, mkdtemp, readFile, rename, writeFile } = require('node:fs/promises')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const { _electron } = require('playwright')

const root = join(__dirname, '..'), hash = bytes => createHash('sha256').update(bytes).digest('hex')
const url = 'https://studio.tripo3d.ai/workspace/generate/test-lantern-123e4567-e89b-42d3-a456-426614174000'
let app, page
const errors = [], button = name => page.getByRole('button', { name, exact: true })
const choose = path => app.evaluate(({dialog}, path) => {
  dialog.showOpenDialog = async () => ({ canceled: !path, filePaths: path ? [path] : [] })
}, path)
const meshes = () => page.evaluate(() => window.trial.api.getSceneElements().filter(e => e.customData?.muraMesh))
async function launch(profile) {
  const env = { ...process.env }
  for (const key of ['ELECTRON_RUN_AS_NODE','ELECTRON_RENDERER_URL','TRIPO_API_KEY']) delete env[key]
  app = await _electron.launch({ executablePath: require('electron'), args: [root, '--verify-board', '--user-data-dir=' + profile], env })
  page = await app.firstWindow(); page.setDefaultTimeout(10000)
  page.on('pageerror', e => errors.push(String(e)))
  await page.waitForFunction(() => window.trial?.api)
  await (await page.context().newCDPSession(page)).send('Emulation.setFocusEmulationEnabled', { enabled: true })
  assert.equal(await app.evaluate(({ BrowserWindow, shell }) => {
    global.openedStudio = []
    const record = async url => { global.openedStudio.push(url) }
    shell.openExternal = record
    return shell.openExternal === record && BrowserWindow.getAllWindows().every(win => !win.isVisible())
  }), true, 'Verification requires hidden windows and a stubbed system browser.')
}
async function close() {
  const closed = page.waitForEvent('close')
  await app.evaluate(({BrowserWindow}) => BrowserWindow.getAllWindows()[0].close())
  await closed; await app.close(); app = null
}
function triangle(height) {
  const bin = Buffer.from(new Float32Array([-1,0,0, 1,0,0, 0,height,0]).buffer)
  const scene = { asset:{ version:'2.0' }, scene:0, scenes:[{nodes:[0]}], nodes:[{mesh:0}],
    meshes:[{primitives:[{attributes:{POSITION:0},material:0}]}], materials:[{doubleSided:true,pbrMetallicRoughness:{baseColorFactor:[0.3,0.7,0.6,1]}}],
    buffers:[{byteLength:bin.length}], bufferViews:[{buffer:0,byteLength:bin.length}],
    accessors:[{bufferView:0,componentType:5126,count:3,type:'VEC3',min:[-1,0,0],max:[1,height,0]}] }
  const json = JSON.stringify(scene), chunk = Buffer.from(json.padEnd(Math.ceil(json.length/4)*4))
  const bytes = Buffer.alloc(28 + chunk.length + bin.length)
  bytes.write('glTF'); bytes.writeUInt32LE(2,4); bytes.writeUInt32LE(bytes.length,8)
  bytes.writeUInt32LE(chunk.length,12); bytes.write('JSON',16); chunk.copy(bytes,20)
  const next = 20 + chunk.length
  bytes.writeUInt32LE(bin.length,next); bytes.write('BIN\0',next+4); bin.copy(bytes,next+8)
  return bytes
}
async function verify() {
  const temp = await mkdtemp(join(tmpdir(),'mura-tripo-studio-')), profile = join(temp,'profile'), project = join(temp,'project')
  const originalPath = join(temp,'Lantern.glb'), editedPath = join(temp,'Edited lantern.glb')
  const originalBytes = triangle(1), editedBytes = triangle(2)
  await mkdir(project); await writeFile(originalPath,originalBytes); await writeFile(editedPath,editedBytes)
  await launch(profile); await choose(project); await button('Save project as...').click()
  await page.getByRole('status').filter({hasText:/^Saved$/}).waitFor()
  await button('Mesh').click(); await choose(originalPath); await button('Choose mesh file').click()
  await page.getByLabel('Import storage').selectOption('copy'); await button('Add to board').click()
  await page.waitForFunction(() => window.trial.api.getSceneElements().some(e => e.customData?.muraMesh))
  await button('Details').click(); await button('Inspect 3D').waitFor()
  assert.equal(await button('Attach Studio editor link').count(), 0, 'Ordinary meshes have no remote Studio action.')
  const [original] = await meshes()
  // Inject only the metadata the asynchronous provider would have returned. No account, task, or credits.
  await page.evaluate(id => {
    const api = window.trial.api
    const marker = {runId:'fixture-run',outputId:'fixture-output',taskId:'fixture-task',taskType:'multiview_to_model',role:'model',kind:'mesh',generatorId:'fixture-generator'}
    api.updateScene({elements:api.getSceneElements().map(e => e.id === id ? {...e,version:e.version+1,versionNonce:e.versionNonce+1,customData:{...e.customData,muraTripoOutput:marker}} : e)})
  },original.id)
  await button('Attach Studio editor link').click()
  const field = page.getByLabel('Model editor URL')
  await field.fill(url+'?token=redacted'); await button('Save editor link').click()
  await page.getByRole('alert').filter({hasText:/editor/i}).waitFor()
  assert.equal((await meshes())[0].customData.muraTripoStudioUrl,undefined)
  await field.fill(url); await button('Save editor link').click(); await button('Open in Tripo Studio').waitFor()
  assert.deepEqual(await app.evaluate(() => global.openedStudio), [])
  await button('Open in Tripo Studio').click()
  assert.deepEqual(await app.evaluate(() => global.openedStudio), [url])
  assert.match(await page.getByLabel('Item details').innerText(),/remaining retries in Studio/i)
  await choose(null); await button('Import edited version...').click()
  await button('Import edited version...').waitFor()
  assert.equal((await meshes()).length,1)
  await choose(editedPath); await button('Import edited version...').click()
  await page.waitForFunction(() => window.trial.api.getSceneElements().some(e => e.customData?.muraTripoMeshVersion))
  const [kept,edited] = await meshes()
  assert.equal(kept.id,original.id); assert.equal(kept.fileId,original.fileId)
  assert.deepEqual(kept.customData.muraMesh,original.customData.muraMesh)
  assert.equal(edited.customData.muraTripoOutput,undefined)
  assert.equal(edited.customData.muraTripoStudioUrl,undefined)
  assert.equal(edited.customData.muraTripoMeshVersion.originalSourceId,original.customData.muraMesh.sourceId)
  assert.notEqual(edited.customData.muraMesh.sourceId,kept.customData.muraMesh.sourceId)
  for (const bytes of [originalBytes,editedBytes]) assert.deepEqual(await readFile(join(project,'assets',hash(bytes)+'.glb')),bytes)
  await button('Inspect 3D').click(); await page.locator('.mesh-count').waitFor(); await button('Done').click()
  await rename(originalPath,originalPath+'.moved'); await rename(editedPath,editedPath+'.moved'); await close()
  await launch(profile)
  await page.waitForFunction(() => window.trial.api.getSceneElements().some(e => e.customData?.muraTripoMeshVersion))
  await page.evaluate(id => window.trial.api.updateScene({appState:{selectedElementIds:{[id]:true}}}),original.id)
  await button('Open in Tripo Studio').waitFor()
  assert.deepEqual(await app.evaluate(() => global.openedStudio), [])
  assert.match(await page.getByLabel('Item details').innerText(), /Edited lantern.glb/)
  assert.deepEqual(errors,[]); await close()
  console.log('PASS hidden result Details, attach/reject/open without launching a browser, isolated copied edit, local inspection, and restart. Temporary project:',temp)
}
verify().catch(error => {console.error(error);process.exitCode=1}).finally(async () => {
  if (app) await app.evaluate(({app}) => app.exit()).catch(() => {})
})
