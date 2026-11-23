import { createHash } from 'node:crypto'
import { lstat, open, readFile, type FileHandle } from 'node:fs/promises'
import type { BigIntStats } from 'node:fs'
import { defaultCacheSettings, type CacheSettings } from '../shared/cacheSettings'

function identity(info: BigIntStats) {
  return `${info.dev}:${info.ino}:${info.size}:${info.mtimeNs}:${info.ctimeNs}`
}
async function regularStat(path: string) {
  const info = await lstat(path, { bigint: true })
  if (!info.isFile() || info.isSymbolicLink()) throw new Error(`Expected a regular project file: ${path}`)
  return info
}
async function stamp(path: string) { return identity(await regularStat(path)) }
export async function originalSize(path: string) { return Number((await regularStat(path)).size) }
function checkRaster(header: Buffer, mime: string) {
  const actual = header.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex')) ? 'image/png'
    : header[0] === 255 && header[1] === 216 && header[2] === 255 ? 'image/jpeg'
    : header.toString('latin1', 0, 4) === 'RIFF' && header.toString('latin1', 8, 12) === 'WEBP' ? 'image/webp' : ''
  if (!actual || mime !== actual) throw new Error('Original image does not match its saved PNG, JPEG or WebP type')
}
async function checkedFile<T>(path: string, before: string, read: (file: FileHandle) => Promise<T>): Promise<T> {
  const file = await open(path, 'r')
  try {
    if (identity(await file.stat({bigint:true})) !== before) throw new Error('Original changed before reading; reopen the board')
    const result = await read(file)
    if (await stamp(path) !== before) throw new Error('Original changed while being read; reopen the board')
    return result
  } finally { await file.close() }
}
export async function readVerifiedOriginal(path: string, hash: string, mime: string, maxBytes = Infinity): Promise<Buffer> {
  const stat = await regularStat(path)
  if (Number(stat.size) > maxBytes) throw new Error(`Image exceeds the ${maxBytes / 1_000_000} MB limit`)
  return checkedFile(path, identity(stat), async file => {
    const bytes = await file.readFile()
    if (createHash('sha256').update(bytes).digest('hex') !== hash) throw new Error(`Asset integrity check failed: ${hash}`)
    checkRaster(bytes, mime)
    return bytes
  })
}
export class AssetCache {
  private entries = new Map<string, { stamp: string; hash: string; mime: string; dataURL: string }>()
  private verified = new Map<string, string>()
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
    const stampLimit = this.maxBytes > 0 ? Math.min(2048, this.maxEntries) : 0
    while (this.verified.size > stampLimit) this.verified.delete(this.verified.keys().next().value!)
  }
  get stats() { return { hits: this.hits, reads: this.reads, bytes: this.bytes } }
  clear() { this.entries.clear(); this.verified.clear(); this.bytes = 0 }
  async verifyOriginal(path: string, hash: string, mime: string): Promise<void> {
    const before = await stamp(path), key = `${before}:${hash}:${mime}`
    if (this.verified.get(path) === key) {
      this.verified.delete(path); this.verified.set(path, key); this.hits++; return
    }
    this.verified.delete(path); this.reads++
    await checkedFile(path, before, async file => {
      const digest = createHash('sha256'), header = Buffer.alloc(12)
      const { bytesRead } = await file.read(header, 0, header.length, 0)
      for await (const chunk of file.createReadStream({ start: 0, autoClose: false, highWaterMark: 256 * 1024 })) digest.update(chunk)
      if (digest.digest('hex') !== hash) throw new Error(`Asset integrity check failed: ${hash}`)
      checkRaster(header.subarray(0, bytesRead), mime)
    })
    this.verified.set(path, key); this.trim()
  }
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
