import { lstat, mkdir, readFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { atomicWrite } from '../projectStore'

interface KeyStorage {
  isAsyncEncryptionAvailable(): Promise<boolean>
  getSelectedStorageBackend(): string
  encryptStringAsync(key: string): Promise<Buffer>
  decryptStringAsync(encrypted: Buffer): Promise<{ result: string; shouldReEncrypt: boolean }>
}

const missing = (error: unknown) => (error as NodeJS.ErrnoException).code === 'ENOENT'
const invalidFile = 'The saved Tripo credential file is invalid. Replace or clear it in AI connections.'

export function normalizeTripoKey(value: unknown): string {
  const key = typeof value === 'string' ? value.trim() : ''
  if (!key || key.length > 4096 || !/^[A-Za-z0-9._~+/=-]+$/.test(key)) {
    throw new Error('Enter the Tripo API key by itself, without spaces or an Authorization header.')
  }
  return key
}

export class TripoCredentials {
  readonly #env: Record<string, string | undefined>
  readonly #directory: string
  readonly #file: string
  #writes = Promise.resolve()

  constructor(profile: string, private readonly storage: KeyStorage, env: Record<string, string | undefined> = process.env, private readonly platform = process.platform) {
    this.#env = env
    this.#directory = join(profile, 'tripo-credentials')
    this.#file = join(this.#directory, 'api-key.bin')
  }

  private environmentKey() {
    const value = this.#env.TRIPO_API_KEY
    return value?.trim() ? normalizeTripoKey(value) : undefined
  }

  private async checkDirectory(create = false) {
    if (create) await mkdir(this.#directory, { recursive: true, mode: 0o700 })
    try {
      const info = await lstat(this.#directory)
      if (!info.isDirectory() || info.isSymbolicLink()) throw new Error('The Tripo credential directory must not be a link.')
      return true
    } catch (error) { if (missing(error)) return false; throw error }
  }

  private async hasFile() {
    if (!await this.checkDirectory()) return false
    try {
      const info = await lstat(this.#file)
      if (!info.isFile() || info.isSymbolicLink() || info.size <= 0 || info.size > 65536) throw new Error(invalidFile)
      return true
    } catch (error) { if (missing(error)) return false; throw error }
  }

  private async requireSecureStorage() {
    try {
      if (await this.storage.isAsyncEncryptionAvailable() &&
          (this.platform !== 'linux' || ['gnome_libsecret', 'kwallet', 'kwallet5', 'kwallet6'].includes(this.storage.getSelectedStorageBackend()))) return
    } catch { /* Never include credential backend diagnostics in IPC errors. */ }
    throw new Error('OS secure storage is unavailable. Set TRIPO_API_KEY before launching Mura instead.')
  }

  private update(run: () => Promise<void>) {
    const result = this.#writes.then(run)
    this.#writes = result.catch(() => {})
    return result
  }

  async status(): Promise<{ configured: boolean; source: 'environment' | 'stored' | 'none' }> {
    if (this.environmentKey()) return { configured: true, source: 'environment' }
    await this.#writes
    if (await this.hasFile()) return { configured: true, source: 'stored' }
    return { configured: false, source: 'none' }
  }

  async get(): Promise<string> {
    const envKey = this.environmentKey()
    if (envKey) return envKey
    await this.#writes
    if (!await this.hasFile()) throw new Error('Configure a Tripo API key in AI connections, or set TRIPO_API_KEY before launching Mura.')
    await this.requireSecureStorage()
    try {
      const { result } = await this.storage.decryptStringAsync(await readFile(this.#file))
      return normalizeTripoKey(result)
    } catch { throw new Error('Could not decrypt the saved Tripo API key. Replace it in AI connections or set TRIPO_API_KEY.') }
  }

  async save(input: string): Promise<void> {
    const key = normalizeTripoKey(input)
    await this.update(async () => {
      await this.requireSecureStorage()
      let encrypted: Buffer
      try { encrypted = await this.storage.encryptStringAsync(key) }
      catch { throw new Error('OS secure storage could not encrypt the Tripo API key. The saved key was not changed.') }
      await this.checkDirectory(true)
      await atomicWrite(this.#file, encrypted)
    })
  }

  async clear(): Promise<void> {
    await this.update(async () => { if (await this.checkDirectory()) await rm(this.#file, { force: true }) })
  }
}
