import { spawn } from 'node:child_process'
import { mkdir, open } from 'node:fs/promises'
import { isAbsolute, join, resolve } from 'node:path'
import { createServer } from 'node:net'
import { setTimeout as delay } from 'node:timers/promises'
import { validateGenerationSettings, type ComfyStatus, type GenerationSettings } from '../../shared/generation'
import { comfyLaunchArguments, type NativeComfyInstallation } from './installations'

async function probe(url: string): Promise<{ argv?: unknown[] } | null> {
  let response: Response
  try { response = await fetch(`${url}/system_stats`, { signal: AbortSignal.timeout(2000), redirect: 'error' }) }
  catch (error: any) {
    if (error.cause?.code === 'ECONNREFUSED') return null
    throw new Error(`ComfyUI is not responding at ${url}. Check the address or its owning application. ${error.message}`)
  }
  if (!response.ok) throw new Error(`Another service, or an unhealthy ComfyUI, is using ${url}. Choose a different address in AI connections.`)
  let value: { system?: { comfyui_version?: string; argv?: unknown[] } }
  try { value = await response.json() }
  catch { throw new Error(`${url} is not a ComfyUI server. Change the address in AI connections.`) }
  if (typeof value.system?.comfyui_version !== 'string') throw new Error(`${url} is not a ComfyUI server. Change the address in AI connections.`)
  return value.system
}

function requireMatchingServer(current: { argv?: unknown[] }, entry: NativeComfyInstallation, url: string) {
  const script = current.argv?.[0]
  if (typeof script !== 'string' || !isAbsolute(script) || resolve(script).toLowerCase() !== join(entry.directory, 'main.py').toLowerCase()) {
    throw new Error(`ComfyUI is already running at ${url}, but its installation cannot be matched to ${entry.name}. Choose "Running server" to use it, or change the port. It was not stopped.`)
  }
}

// A refused HTTP connection does not mean Windows will let ComfyUI bind this port.
async function checkLaunchPort(url: URL) {
  const port = Number(url.port || 80)
  await new Promise<void>((resolve, reject) => {
    const listener = createServer(socket => socket.destroy())
    listener.once('error', (error: NodeJS.ErrnoException) => {
      const reason = error.code === 'EACCES' ? 'access was denied (the port may be reserved)' :
        error.code === 'EADDRINUSE' ? 'the address is already in use' : error.message
      reject(new Error(`ComfyUI cannot use port ${port}: ${reason}. Choose another port in AI connections > Connection address, then start ComfyUI again.`))
    })
    listener.listen(port, '127.0.0.1', () => listener.close(error => error ? reject(error) : resolve()))
  })
}

const messageOf = (error: unknown) => error instanceof Error ? error.message : String(error)

export class ComfyService {
  private value: ComfyStatus = { state: 'stopped', message: 'ComfyUI is not started.', url: '' }
  private pending?: { key: string; promise: Promise<ComfyStatus> }
  private checkRevision = 0
  constructor(private readonly userData: string, private readonly installation: (id: string) => Promise<NativeComfyInstallation>, private readonly changed: () => void) {}
  get status() { return { ...this.value } }
  get starting() { return !!this.pending }
  private set(state: ComfyStatus['state'], message: string, url: string) {
    this.value = { state, message, url }; this.changed(); return this.status
  }
  async check(settings: GenerationSettings, { preserveFailure = true } = {}): Promise<ComfyStatus> {
    if (this.pending) return this.status
    const { comfyUrl: url } = validateGenerationSettings(settings)
    const revision = ++this.checkRevision
    const publish = (state: ComfyStatus['state'], message: string) => revision === this.checkRevision && !this.pending ? this.set(state, message, url) : this.status
    try {
      const current = await probe(url)
      if (current) {
        if (settings.comfyInstallationId) requireMatchingServer(current, await this.installation(settings.comfyInstallationId), url)
        return publish('ready', 'ComfyUI is ready.')
      }
      if (preserveFailure && this.value.state === 'failed' && this.value.url === url) return this.status
      return publish('stopped', 'ComfyUI is stopped. Start it here or press Generate.')
    } catch (error) { return publish('failed', messageOf(error)) }
  }
  async browserUrl(input: GenerationSettings) {
    const settings = validateGenerationSettings(input)
    let status = await this.check(settings)
    if (status.state === 'starting') {
      // Join an existing start; opening the GUI must never launch a second server.
      const pending = this.pending
      if (pending && pending.key !== `${settings.comfyInstallationId}|${settings.comfyUrl}`) throw new Error('The ComfyUI connection has changed. Open it again.')
      status = pending ? await pending.promise : this.status
    }
    if (status.state !== 'ready') throw new Error(status.state === 'stopped' ?
      'ComfyUI is not running. Start it from AI connections, then try again.' : status.message)
    return status.url
  }
  async autoStart(settings: GenerationSettings) {
    if (settings.comfyAutoStart) { try { await this.start(settings) } catch { /* The status remains visible; app startup must not fail. */ } }
  }
  start(input: GenerationSettings, signal?: AbortSignal): Promise<ComfyStatus> {
    if (signal) {
      if (signal.aborted) return Promise.reject(signal.reason)
      // A cancelled job stops waiting, not the shared server startup.
      const starting = this.start(input)
      return new Promise((resolve, reject) => {
        const abort = () => { signal.removeEventListener('abort', abort); reject(signal.reason) }
        signal.addEventListener('abort', abort, { once: true })
        starting.then(value => { signal.removeEventListener('abort', abort); resolve(value) },
          error => { signal.removeEventListener('abort', abort); reject(error) })
      })
    }
    const settings = validateGenerationSettings(input), key = `${settings.comfyInstallationId}|${settings.comfyUrl}`
    if (this.pending) {
      if (this.pending.key !== key) return Promise.reject(new Error('Wait for ComfyUI startup to finish before changing installations.'))
      return this.pending.promise
    }
    this.checkRevision++
    this.set('starting', 'Starting ComfyUI. A first start can take several minutes; your board stays available.', settings.comfyUrl)
    const promise = this.launch(settings).catch(error => {
      this.set('failed', messageOf(error), settings.comfyUrl); throw error
    }).finally(() => { this.pending = undefined })
    this.pending = { key, promise }
    return promise
  }
  private async launch(settings: GenerationSettings): Promise<ComfyStatus> {
    const url = settings.comfyUrl
    const entry = settings.comfyInstallationId ? await this.installation(settings.comfyInstallationId) : undefined
    const current = await probe(url)
    if (current) {
      if (entry) requireMatchingServer(current, entry, url)
      return this.set('ready', 'Using the running ComfyUI server. No new process was started.', url)
    }
    if (!entry) throw new Error('Choose a ComfyUI installation to start, or start your external server and connect to it.')
    const address = new URL(url)
    if (address.hostname === '[::1]') throw new Error('Use http://127.0.0.1 with a port when starting a selected installation.')
    await checkLaunchPort(address)
    const data = join(this.userData, 'comfy', entry.id)
    for (const folder of ['input', 'output', 'user', 'temp']) await mkdir(join(data, folder), { recursive: true })
    const args = await comfyLaunchArguments(entry, url, data), logPath = join(data, 'server.log'), log = await open(logPath, 'a')
    let failure = '', exited = false
    const child = spawn(entry.python, args, { cwd: entry.directory, windowsHide: true, detached: true, stdio: ['ignore', log.fd, log.fd] })
    child.on('error', error => { failure = error.message })
    child.on('exit', code => {
      exited = true; failure ||= `Server exited with code ${code}.`
      if (!this.pending && this.value.url === url && this.value.state === 'ready') this.set('failed', `${entry.name} stopped. See ${logPath}.`, url)
    })
    child.unref()
    try {
      const deadline = Date.now() + 5 * 60 * 1000
      while (!failure && !exited && Date.now() < deadline) {
        const available = await probe(url)
        if (available) {
          const script = available.argv?.[0]
          if (typeof script !== 'string' || resolve(script).toLowerCase() !== join(entry.directory, 'main.py').toLowerCase()) throw new Error('A different ComfyUI server claimed this address during startup.')
          return this.set('ready', `${entry.name} is ready. Existing models are used in place.`, url)
        }
        await delay(500)
      }
      throw new Error(failure || 'Startup exceeded five minutes.')
    } catch (error) {
      // ComfyUI can start more programs. On Windows they end with it; elsewhere the whole group has to be stopped.
      if (!exited) {
        try { process.platform === 'win32' ? child.kill() : process.kill(-child.pid!) } catch { /* It has just ended. */ }
      }
      throw new Error(`ComfyUI did not start: ${messageOf(error)} See ${logPath}. Existing servers were not stopped.`)
    } finally { await log.close() }
  }
}
