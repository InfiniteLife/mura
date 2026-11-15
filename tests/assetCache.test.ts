import { afterEach, expect, test } from 'vitest'
import { mkdtemp, rm, writeFile, unlink, utimes, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { createHash } from 'node:crypto'
import { AssetCache } from '../src/main/assetCache'

const roots: string[] = []
const hash = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex')
async function fixture() {
  const root = await mkdtemp(join(tmpdir(), 'mura-asset-cache-')); roots.push(root)
  const bytes = Buffer.from('original asset bytes'), path = join(root, 'asset.png')
  await writeFile(path, bytes)
  return { root, bytes, path }
}
afterEach(async () => { for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true }) })
test('reuses verified bytes, but detects modified and missing assets including restored modification time', async () => {
  const { path, bytes } = await fixture(), cache = new AssetCache()
  const original = await cache.read(path, hash(bytes), 'image/png')
  expect(await cache.read(path, hash(bytes), 'image/png')).toBe(original)
  expect(cache.stats.hits).toBe(1); expect(cache.stats.reads).toBe(1)
  const before = await stat(path)
  await writeFile(path, Buffer.from('damaged! asset bytes'))
  await utimes(path, before.atime, before.mtime)
  await expect(cache.read(path, hash(bytes), 'image/png')).rejects.toThrow(/integrity/)
  await unlink(path)
  await expect(cache.read(path, hash(bytes), 'image/png')).rejects.toThrow()
})
test('bounds retained data and evicts least-recently-used entries instead of growing indefinitely', async () => {
  const { root, path, bytes } = await fixture(), url = `data:image/png;base64,${bytes.toString('base64')}`
  const cache = new AssetCache(url.length * 2 * 2)
  const second = join(root, 'second.png'), third = join(root, 'third.png')
  await writeFile(second, bytes); await writeFile(third, bytes)
  await cache.read(path, hash(bytes), 'image/png'); await cache.read(second, hash(bytes), 'image/png')
  await cache.read(path, hash(bytes), 'image/png'); await cache.read(third, hash(bytes), 'image/png')
  const reads = cache.stats.reads
  await cache.read(path, hash(bytes), 'image/png')
  expect(cache.stats.reads).toBe(reads)
  await cache.read(second, hash(bytes), 'image/png')
  expect(cache.stats.reads).toBe(reads + 1)
  expect(cache.stats.bytes).toBeLessThanOrEqual(url.length * 2 * 2)
  cache.clear(); expect(cache.stats.bytes).toBe(0)
})

test('lowering file limits immediately evicts cached entries and zero disables retention', async () => {
  const { root, path, bytes } = await fixture(), cache = new AssetCache(), second = join(root, 'second.png')
  await writeFile(second, bytes)
  await cache.read(path, hash(bytes), 'image/png'); await cache.read(second, hash(bytes), 'image/png')
  cache.configure({ boardCount: 3, imageMemoryMiB: 256, fileMemoryMiB: 192, fileCount: 1 })
  await cache.read(second, hash(bytes), 'image/png'); expect(cache.stats.hits).toBe(1)
  await cache.read(path, hash(bytes), 'image/png'); expect(cache.stats.reads).toBe(3)
  cache.configure({ boardCount: 3, imageMemoryMiB: 256, fileMemoryMiB: 0, fileCount: 1 })
  expect(cache.stats.bytes).toBe(0)
  await cache.read(path, hash(bytes), 'image/png'); expect(cache.stats.bytes).toBe(0)
  cache.configure({ boardCount: 3, imageMemoryMiB: 256, fileMemoryMiB: 192, fileCount: 0 })
  await cache.read(path, hash(bytes), 'image/png'); expect(cache.stats.bytes).toBe(0)
})
