import { afterEach, expect, test } from 'vitest'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { basename, join, resolve, sep } from 'node:path'
import { tmpdir } from 'node:os'
import { defaultCacheSettings, validateCacheSettings } from '../src/shared/cacheSettings'
import { readCacheSettings, writeCacheSettings } from '../src/main/cacheSettings'

const roots: string[] = []
async function fixture() { const root = await mkdtemp(join(tmpdir(), 'mura-settings-')); roots.push(root); return root }
afterEach(async () => { for (const root of roots.splice(0)) {
  if (!resolve(root).startsWith(resolve(tmpdir()) + sep) || !basename(root).startsWith('mura-settings-')) throw new Error('Unexpected settings fixture path')
  await rm(root, { recursive: true, force: true })
} })

test('accepts whole-number cache budgets including disabling image/file retention', () => {
  expect(validateCacheSettings(defaultCacheSettings)).toEqual(defaultCacheSettings)
  const disabled = { boardCount: 1, imageMemoryMiB: 0, fileMemoryMiB: 0, fileCount: 0 }
  expect(validateCacheSettings(disabled)).toEqual(disabled)
  for (const invalid of [null, {}, { ...disabled, boardCount: 0 }, { ...disabled, imageMemoryMiB: -1 },
    { ...disabled, fileMemoryMiB: 1.5 }, { ...disabled, fileCount: '200' }, { ...disabled, imageMemoryMiB: 65537 }]) {
    expect(() => validateCacheSettings(invalid)).toThrow(/cache|limit/i)
  }
})

test('persists validated settings locally and rejects invalid changes without replacing the file', async () => {
  const root = await fixture(), value = { boardCount: 8, imageMemoryMiB: 2048, fileMemoryMiB: 512, fileCount: 2048 }
  expect(await readCacheSettings(root)).toEqual({ settings: defaultCacheSettings })
  await writeCacheSettings(root, value)
  expect(await readCacheSettings(root)).toEqual({ settings: value })
  const before = await readFile(join(root, 'cache-settings.json'), 'utf8')
  await expect(writeCacheSettings(root, { ...value, boardCount: NaN })).rejects.toThrow()
  expect(await readFile(join(root, 'cache-settings.json'), 'utf8')).toBe(before)
  await writeFile(join(root, 'cache-settings.json'), '{broken')
  expect(await readCacheSettings(root)).toMatchObject({ settings: defaultCacheSettings, warning: expect.stringMatching(/default/i) })
  expect(await readFile(join(root, 'cache-settings.json'), 'utf8')).toBe('{broken')
})
