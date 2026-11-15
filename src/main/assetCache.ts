import { createHash } from 'node:crypto'
import { lstat, readFile } from 'node:fs/promises'
import { defaultCacheSettings, type CacheSettings } from '../shared/cacheSettings'

async function stamp(path: string) {
  const info = await lstat(path, { bigint: true })
  if (!info.isFile() || info.isSymbolicLink()) throw new Error(`Expected a regular project file: ${path}`)
  return `${info.dev}:${info.ino}:${info.size}:${info.mtimeNs}:${info.ctimeNs}`
}
export class AssetCache {
  private entries = new Map<string, { stamp: string; hash: string; mime: string; dataURL: string }>()
  private bytes = 0
  private hits = 0
  private reads = 0
  constructor(private maxBytes = defaultCacheSettings.fileMemoryMiB * 1024 * 1024, private maxEntries = defaultCacheSettings.fileCount) {}
  configure(settings: CacheSettings) {
    this.maxBytes = settings.fileMemoryMiB * 1024 * 1024; this.maxEntries = settings.fileCount
    this.trim()
  }
  private trim() {
    while (this.entries.size && (this.bytes > this.maxBytes || this.entries.size > this.maxEntries)) this.remove(this.entries.keys().next().value!)
  }
  get stats() { return { hits: this.hits, reads: this.reads, bytes: this.bytes } }
  clear() { this.entries.clear(); this.bytes = 0 }
  private remove(path: string) {
    const previous = this.entries.get(path)
    if (previous) { this.bytes -= previous.dataURL.length * 2; this.entries.delete(path) }
  }
  async read(path: string, hash: string, mime: string): Promise<string> {
    let before: string
    try { before = await stamp(path) } catch (error) { this.remove(path); throw error }
    const cached = this.entries.get(path)
    if (cached?.stamp === before && cached.hash === hash && cached.mime === mime) {
      this.entries.delete(path); this.entries.set(path, cached); this.hits++; return cached.dataURL
    }
    this.remove(path); this.reads++
    const bytes = await readFile(path)
    if (createHash('sha256').update(bytes).digest('hex') !== hash) throw new Error(`Asset integrity check failed: ${hash}`)
    if (await stamp(path) !== before) throw new Error(`Asset changed while being read; reopen the board: ${path}`)
    const dataURL = `data:${mime};base64,${bytes.toString('base64')}`, size = dataURL.length * 2
    if (size <= this.maxBytes && this.maxEntries > 0) {
      this.entries.set(path, { stamp: before, hash, mime, dataURL }); this.bytes += size
      this.trim()
    }
    return dataURL
  }
}
