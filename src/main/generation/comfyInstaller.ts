import { randomUUID } from 'node:crypto'
import { lstat, mkdir, realpath, rename, rm, rmdir, statfs, writeFile, link } from 'node:fs/promises'
import { basename, dirname, isAbsolute, join, relative } from 'node:path'
import type { ComfySetupPlan, ComfySetupState } from '../../shared/comfySetup'
import { comfyLaunchArguments, detectComfyFolder, discoverComfyInstallations, rememberComfyFolder, type ComfyLocations } from './installations'
import { detectSetupHardware, downloadVerified, extractPortable, hashMatches, verifySetupFilesystem, type SetupArtifact, type SetupHardware } from './setupFiles'
import { portable, setupSources, starterModels, type ModelArtifact } from './setupManifest'
import { atomicWrite } from '../projectStore'

interface Options {
  package: SetupArtifact; models: ModelArtifact[]; unpackedBytes: number
  hardware: () => Promise<SetupHardware>; freeSpace: (path: string) => Promise<number>
  filesystem?: (path: string) => Promise<void>
}
interface NativePlan { parent: string; public: ComfySetupPlan; files: { artifact: SetupArtifact; cache: string; reuse?: string; model?: ModelArtifact }[] }
async function exists(path: string) { try { await lstat(path); return true } catch (error: any) { if (error.code === 'ENOENT') return false; throw error } }
// The verified archive extracts to 4.55 GB; reserve 6 GiB plus the separate temporary-space allowance.
const defaults: Options = { package: portable, models: starterModels, unpackedBytes: 6 * 1024 ** 3, hardware: detectSetupHardware,
  freeSpace: async path => { const info = await statfs(path); return info.bavail * info.bsize } }

export class ComfyInstaller {
  private value: ComfySetupState = { phase: 'idle', message: 'Install ComfyUI and the image starter workflows, or reuse an existing installation.' }
  private plan?: NativePlan
  private pending?: Promise<ComfySetupState>
  private controller?: AbortController
  constructor(private readonly locations: ComfyLocations, private readonly changed: (state: ComfySetupState) => void, private readonly options: Options = defaults) {}
  get state() { return structuredClone(this.value) }
  private set(update: ComfySetupState) { this.value = update; this.changed(this.state) }
  private operation(action: (signal: AbortSignal) => Promise<void>): Promise<ComfySetupState> {
    if (this.pending) return Promise.reject(new Error('A ComfyUI setup operation is already in progress.'))
    const controller = new AbortController(); this.controller = controller
    this.pending = action(controller.signal).catch(async error => {
      const cancelled = controller.signal.aborted && (error === controller.signal.reason || error?.name === 'AbortError')
      const detail = String(error).slice(0, 16384), log = join(this.locations.userData, 'comfy-setup-last.json')
      let logMessage = ` Details: ${log}`
      try { await atomicWrite(log, JSON.stringify({ ...this.value, time: new Date().toISOString(), error: detail }, null, 2) + '\n') }
      catch (loggingError) { logMessage = ` The setup failure log could not be saved: ${String(loggingError)}` }
      this.set({ phase: cancelled ? 'cancelled' : 'failed', message: (cancelled ? 'Setup cancelled. Completed downloads are kept for the next attempt.' : detail) + logMessage, plan: this.plan?.public })
    }).then(() => this.state).finally(() => { this.pending = undefined; this.controller = undefined })
    return this.pending
  }
  prepare(chosenParent: string): Promise<ComfySetupState> {
    return this.operation(async signal => {
      this.plan = undefined; this.set({ phase: 'checking', message: 'Checking hardware, space and existing models...' })
      const parent = await realpath(chosenParent), destination = join(parent, 'MuraComfyUI')
      if (await exists(destination)) throw new Error(`${destination} already exists. Nothing was changed. Choose another location, or use Choose another installation to connect it.`)
      const hardware = await this.options.hardware(), roots = [...new Set((await discoverComfyInstallations(this.locations)).map(entry => entry.modelDirectory))]
      let filesystemIssue = ''
      try { await (this.options.filesystem || verifySetupFilesystem)(parent) } catch (error) { filesystemIssue = String(error) }
      const cacheRoot = join(parent, '.mura-comfy-downloads')
      if (await exists(cacheRoot) && (await lstat(cacheRoot)).isSymbolicLink()) throw new Error('The setup download directory is a link. Choose another installation location.')
      const files: NativePlan['files'] = [], items: ComfySetupPlan['items'] = []
      for (const artifact of [this.options.package, ...this.options.models]) {
        signal.throwIfAborted()
        this.set({ phase: 'checking', message: `Checking ${artifact.name}. Existing files are verified, not copied...` })
        const model = 'relativePath' in artifact ? artifact as ModelArtifact : undefined
        let reuse: string | undefined
        if (model) for (const root of roots) {
          const candidate = join(root, model.relativePath)
          if (await hashMatches(candidate, artifact, signal)) { reuse = candidate; break }
        }
        const cache = join(cacheRoot, artifact.sha256 + (model ? '.safetensors' : '.7z'))
        const cached = !reuse && await hashMatches(cache, artifact, signal)
        if (!reuse && !cached && await exists(cache)) throw new Error(`Existing cached download is damaged: ${cache}. It was not overwritten. Remove that cached file explicitly before trying again.`)
        files.push({ artifact, cache, model, reuse })
        items.push({ name: artifact.name, bytes: artifact.bytes, action: reuse ? 'reuse' : cached ? 'cached' : 'download', location: reuse })
      }
      const downloadBytes = items.reduce((sum, item) => sum + (item.action === 'download' ? item.bytes : 0), 0)
      const requiredBytes = downloadBytes + this.options.unpackedBytes + 1024 ** 3, availableBytes = await this.options.freeSpace(parent)
      const reason = !hardware.supported ? hardware.message : filesystemIssue || (availableBytes < requiredBytes ? 'Not enough free space. Choose a drive with more room.' : '')
      const plan: ComfySetupPlan = { id: randomUUID(), destination, hardware: hardware.message, items, downloadBytes, requiredBytes, availableBytes,
        canInstall: !reason, reason, sources: setupSources }
      signal.throwIfAborted()
      this.plan = { parent, public: plan, files }
      this.set({ phase: 'review', message: 'Review the downloads and location. Nothing is installed until you confirm.', plan })
    })
  }
  install(id: string): Promise<ComfySetupState> {
    const selected = this.plan
    if (!selected || typeof id !== 'string' || id !== selected.public.id || this.value.phase !== 'review') return Promise.reject(new Error('Review the current installation plan before installing.'))
    if (!selected.public.canInstall) return Promise.reject(new Error(selected.public.reason))
    return this.operation(async signal => {
      const { parent, public: plan, files } = selected
      if (await realpath(parent) !== parent || await exists(plan.destination)) throw new Error('The selected destination changed or already exists. Review setup again; nothing was overwritten.')
      await (this.options.filesystem || verifySetupFilesystem)(parent)
      if (await this.options.freeSpace(parent) < plan.requiredBytes) throw new Error('Available disk space changed. Review setup again before installing.')
      let completed = 0
      const stage = join(parent, `.mura-comfy-stage-${plan.id}`)
      let stageOwned = false
      try {
        for (const file of files) {
          signal.throwIfAborted()
          if (file.reuse) {
            if (!await hashMatches(file.reuse, file.artifact, signal)) throw new Error(`The reused model changed: ${file.reuse}. Review setup again.`)
            continue
          }
          const count = plan.items[files.indexOf(file)].action === 'download' ? file.artifact.bytes : 0
          this.set({ phase: 'downloading', message: `Preparing ${file.artifact.name}...`, plan, progress: plan.downloadBytes ? completed / plan.downloadBytes : undefined })
          await downloadVerified(file.artifact, file.cache, signal, bytes => this.set({ phase: 'downloading', message: `Downloading/verifying ${file.artifact.name}...`, plan,
            progress: plan.downloadBytes ? (completed + (count ? bytes : 0)) / plan.downloadBytes : undefined }))
          completed += count
        }
        this.set({ phase: 'extracting', message: 'Extracting the verified ComfyUI package. This can take a few minutes...', plan })
        await extractPortable(files[0].cache, stage, signal, () => { stageOwned = true })
        const unpacked = join(stage, 'ComfyUI_windows_portable'), code = join(unpacked, 'ComfyUI')
        const shared: Record<string, Record<string, string>> = {}
        for (const [index, file] of files.entries()) {
          if (!file.model) continue
          if (file.reuse) shared[`mura_shared_${index - 1}`] = { [file.model.relativePath.split('/')[0]]: dirname(file.reuse) }
          else {
            const target = join(code, 'models', file.model.relativePath)
            await mkdir(dirname(target), { recursive: true }); await link(file.cache, target)
          }
        }
        await writeFile(join(code, 'extra_model_paths.yaml'), JSON.stringify(shared, null, 2) + '\n', { flag: 'wx' })
        await comfyLaunchArguments(await detectComfyFolder(unpacked), 'http://127.0.0.1:8190', this.locations.userData)
        signal.throwIfAborted()
        this.set({ phase: 'registering', message: 'Finishing installation. Automatic startup will remain off.', plan })
        // Claim exclusively, then publish the intact portable tree with one rename.
        await mkdir(plan.destination)
        try { await rename(unpacked, join(plan.destination, 'ComfyUI_windows_portable')) }
        catch (error) {
          // Nonrecursive: never remove files another process may have placed here.
          try { await rmdir(plan.destination) }
          catch (cleanupError) { throw new Error(`Installation could not be published: ${String(error)}. The empty destination could not be removed: ${String(cleanupError)}`) }
          throw error
        }
        let installation
        try { const { python: _python, ...entry } = await rememberComfyFolder(this.locations, plan.destination); installation = entry }
        catch (error) { throw new Error(`ComfyUI was installed at ${plan.destination}, but could not be added to Mura. Use Choose another installation to connect this folder. ${String(error)}`) }
        this.set({ phase: 'completed', message: 'ComfyUI and the image starter workflows are installed. Choose Use this installation to connect Mura.', plan, installation })
      } finally {
        const local = relative(parent, stage)
        if (!local || isAbsolute(local) || local.startsWith('..') || basename(stage) !== `.mura-comfy-stage-${plan.id}`) throw new Error('Setup cleanup path did not stay inside the chosen folder.')
        // Only this invocation's private extraction directory, never the installation or model sources.
        if (stageOwned) await rm(stage, { recursive: true, force: true })
      }
    })
  }
  async cancel(): Promise<ComfySetupState> {
    if (this.value.phase !== 'registering') this.controller?.abort()
    await this.pending
    return this.state
  }
}
