const assert = require('node:assert/strict')
const { mkdir, writeFile, readFile, stat } = require('node:fs/promises')
const { join, resolve } = require('node:path')
const { buildSync } = require('esbuild')
const { execFileSync } = require('node:child_process')
const repo = resolve(__dirname, '..'), parent = join(repo, '.cache/comfy-installer-live')

async function run() {
  assert.ok(process.argv.includes('--download-package') || process.argv.includes('--verify-runtime'), 'Use --download-package for the official 2 GB package, or --verify-runtime for the existing test installation.')
  await mkdir(parent, { recursive: true })
  const profile = join(parent, 'profile'); await mkdir(profile, { recursive: true })
  const bundle = join(parent, 'native-check.cjs')
  buildSync({ stdin: { contents: "export { ComfyInstaller } from './src/main/generation/comfyInstaller'; export { ComfyService } from './src/main/generation/localComfy'; export { resolveComfyInstallation } from './src/main/generation/installations'; export { comfyCatalog, runComfy } from './src/main/generation/comfyui'", resolveDir: repo }, bundle: true, platform: 'node', format: 'cjs', outfile: bundle })
  const { ComfyInstaller, ComfyService, resolveComfyInstallation, comfyCatalog, runComfy } = require(bundle)
  const locations = { appRoot: repo, appData: process.env.APPDATA, userData: profile }
  if (process.argv.includes('--verify-runtime')) {
    const installed = JSON.parse(await readFile(join(parent, 'result.json'), 'utf8')).installation
    assert.ok(installed, 'Complete the installation check first')
    const settings = { codexPath: '', comfyUrl: 'http://127.0.0.1:8192', comfyInstallationId: installed.id, comfyAutoStart: false }
    const service = new ComfyService(profile, id => resolveComfyInstallation(locations, id), () => console.log(service.status.message))
    try {
      assert.equal((await service.start(settings)).state, 'ready')
      const catalog = await comfyCatalog(settings.comfyUrl)
      assert.ok(catalog.UNETLoader.input.required.unet_name[0].includes('z_image_turbo_int8_convrot.safetensors'))
      const graph = JSON.parse(await readFile(join(repo, 'examples/generation/z-image-turbo-api.json'), 'utf8'))
      const controller = new AbortController(), timeout = setTimeout(() => controller.abort(), 15 * 60 * 1000)
      try {
        const result = await runComfy({ settings, config: { version: 1, provider: 'comfyui', prompt: '', workflow: { name: 'Portable setup check', graph, promptInput: { nodeId: 'prompt', input: 'text' }, imageInputs: [] } },
          prompt: 'A small stone arch with a glowing amber lantern, painterly game concept art, no text.', references: [], directory: parent, signal: controller.signal, progress: message => console.log(message) })
        assert.ok(result.images.length > 0)
        await writeFile(join(parent, 'portable-smoke.png'), result.images[0].data)
        console.log('PASS Fresh portable runtime starts, finds reused models, and generates an original image without installing dependencies.')
      } finally { clearTimeout(timeout) }
    } finally {
      execFileSync('powershell.exe', ['-NoProfile', '-Command', `Get-CimInstance Win32_Process -Filter "Name='python.exe'" | Where-Object {
        $_.CommandLine -and $_.CommandLine.Contains($env:MURA_CHECK_PROFILE) -and $_.CommandLine -match '--port 8192( |$)'
      } | ForEach-Object { Stop-Process -Id $_.ProcessId -ErrorAction SilentlyContinue }`], { windowsHide: true, env: { ...process.env, MURA_CHECK_PROFILE: join(profile, 'comfy') }, timeout: 15000 })
    }
    return
  }
  let last = ''
  const installer = new ComfyInstaller(locations, state => {
    const key = state.phase + ':' + (state.progress === undefined ? state.message : Math.floor(state.progress * 10))
    if (key !== last) { console.log(state.phase, state.progress === undefined ? state.message : Math.floor(state.progress * 100) + '%'); last = key }
  })
  process.on('SIGINT', () => { void installer.cancel() })
  const review = await installer.prepare(parent)
  assert.equal(review.phase, 'review', review.message)
  console.log(JSON.stringify(review.plan, null, 2))
  assert.equal(review.plan.canInstall, true, review.plan.reason)
  assert.ok(review.plan.items.slice(1).every(item => item.action === 'reuse'), 'Contract check refuses additional model downloads; provide the existing starter models first.')
  const result = await installer.install(review.plan.id)
  await writeFile(join(parent, 'result.json'), JSON.stringify(result, null, 2))
  assert.equal(result.phase, 'completed', result.message)
  const modelPaths = JSON.parse(await readFile(join(result.installation.directory, 'extra_model_paths.yaml'), 'utf8'))
  assert.equal(Object.keys(modelPaths).length, 3)
  assert.ok((await stat(join(result.installation.directory, '../python_embeded/python.exe'))).size > 0)
  console.log('PASS Real pinned portable package verified, extracted and registered; all starter models reused in place.')
}
run().catch(error => { console.error(error); process.exitCode = 1 })
