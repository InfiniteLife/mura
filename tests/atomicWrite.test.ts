import { afterEach, expect, test } from 'vitest'
import { mkdtemp, open, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { basename, dirname, join, resolve, sep } from 'node:path'
import { tmpdir } from 'node:os'
import { atomicWrite } from '../src/main/atomicWrite'

// Only Windows refuses to replace a file that something else has open.
const onWindows = test.runIf(process.platform === 'win32')
const roots: string[] = []
async function fixture() {
  const root = await mkdtemp(join(tmpdir(), 'mura-atomic-')); roots.push(root)
  const file = join(root, 'board.json'); await writeFile(file, 'old'); return file
}
afterEach(async () => { for (const root of roots.splice(0)) {
  if (!resolve(root).startsWith(resolve(tmpdir()) + sep) || !basename(root).startsWith('mura-atomic-')) throw new Error('Unexpected fixture path')
  await rm(root, { recursive: true, force: true })
} })

onWindows('waits for a reader to finish instead of failing the save', async () => {
  const file = await fixture(), reader = await open(file, 'r')
  setTimeout(() => void reader.close(), 100)
  await atomicWrite(file, 'new')
  expect(await readFile(file, 'utf8')).toBe('new')
})

onWindows('still reports a file that stays open, without losing the old content or leaving a temporary file', async () => {
  const file = await fixture(), reader = await open(file, 'r')
  try { await expect(atomicWrite(file, 'new')).rejects.toThrow(/EPERM|EACCES|EBUSY/) } finally { await reader.close() }
  expect(await readFile(file, 'utf8')).toBe('old')
  expect(await readdir(dirname(file))).toEqual(['board.json'])
})

onWindows('looks for outside edits again after waiting', async () => {
  const file = await fixture(), reader = await open(file, 'r')
  let checks = 0
  try {
    await expect(atomicWrite(file, 'new', async () => { if (++checks > 1) throw new Error('Changed outside Mura') })).rejects.toThrow('Changed outside Mura')
  } finally { await reader.close() }
  expect(checks).toBe(2)
  expect(await readFile(file, 'utf8')).toBe('old')
})
