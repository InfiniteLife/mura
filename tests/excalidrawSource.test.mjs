import { execFileSync } from 'node:child_process'
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, expect, test } from 'vitest'
import { applyPatchQueue, sourceFingerprint } from '../scripts/excalidraw.mjs'

const folders = []
afterEach(() => {
  for (const path of folders.splice(0)) {
    if (!resolve(path).startsWith(resolve(tmpdir()) + sep) || !basename(path).startsWith('mura-patch-test-')) throw new Error('Unexpected fixture path')
    rmSync(path, { recursive: true, force: true })
  }
})

test('source identity changes with upstream, patches, or build inputs', () => {
  const base = sourceFingerprint('revision', ['patch'], 'lock')
  expect(sourceFingerprint('revision', ['patch'], 'lock')).toBe(base)
  expect(sourceFingerprint('other', ['patch'], 'lock')).not.toBe(base)
  expect(sourceFingerprint('revision', ['changed'], 'lock')).not.toBe(base)
  expect(sourceFingerprint('revision', ['patch'], 'new lock')).not.toBe(base)
})

test('source patches survive a fresh Windows checkout with LF source', () => {
  const dir = mkdtempSync(join(tmpdir(), 'mura-patch-test-')); folders.push(dir)
  const git = (...args) => execFileSync('git', args, { cwd: dir, stdio: 'pipe' })
  git('init', '--quiet'); git('config', 'core.autocrlf', 'true')
  writeFileSync(join(dir, '.gitattributes'), readFileSync(fileURLToPath(new URL('../.gitattributes', import.meta.url))))
  const file = join(dir, 'example.ts'), patch = join(dir, 'change.patch')
  writeFileSync(file, 'old\n'); git('add', '.gitattributes', 'example.ts')
  writeFileSync(file, 'new\n'); writeFileSync(patch, git('diff', '--binary', '--full-index'))
  writeFileSync(file, 'old\n'); git('add', 'change.patch')
  rmSync(patch); git('checkout-index', '--', 'change.patch')
  expect(() => applyPatchQueue(dir, [patch])).not.toThrow()
  expect(readFileSync(file, 'utf8')).toBe('new\n')
})

test('source patches apply, but incompatible upstream content fails clearly', () => {
  const dir = mkdtempSync(join(tmpdir(), 'mura-patch-test-')); folders.push(dir)
  const git = (...args) => execFileSync('git', args, { cwd: dir, stdio: 'pipe' })
  git('init', '--quiet')
  git('config', 'core.autocrlf', 'false')
  writeFileSync(join(dir, 'example.txt'), 'old\n')
  git('add', 'example.txt')
  writeFileSync(join(dir, 'example.txt'), 'new\n')
  const patch = join(dir, 'change.patch')
  writeFileSync(patch, git('diff', '--binary'))
  writeFileSync(join(dir, 'example.txt'), 'old\n')
  applyPatchQueue(dir, [patch])
  expect(readFileSync(join(dir, 'example.txt'), 'utf8')).toBe('new\n')
  writeFileSync(join(dir, 'example.txt'), 'upstream conflict\n')
  expect(() => applyPatchQueue(dir, [patch])).toThrow(/review.*patch/i)
  expect(readFileSync(join(dir, 'example.txt'), 'utf8')).toBe('upstream conflict\n')
})

test('upstream three-way updates retain unrelated changes and expose conflicts', () => {
  const dir = mkdtempSync(join(tmpdir(), 'mura-patch-test-')); folders.push(dir)
  const git = (...args) => execFileSync('git', args, { cwd: dir, stdio: 'pipe' })
  const commit = () => git('-c', 'user.name=Mura Test', '-c', 'user.email=test@mura.invalid', 'commit', '-qm', 'Fixture')
  git('init', '--quiet'); git('config', 'core.autocrlf', 'false')
  const file = join(dir, 'example.txt'), lines = ['old', ...Array.from({ length: 10 }, (_, i) => String(i)), 'tail']
  writeFileSync(file, lines.join('\n') + '\n'); git('add', 'example.txt'); commit()
  writeFileSync(file, ['new', ...lines.slice(1)].join('\n') + '\n')
  const patch = join(dir, 'change.patch'); writeFileSync(patch, git('diff', '--binary', '--full-index'))
  const upstream = [...lines.slice(0, -1), 'upstream tail']
  writeFileSync(file, upstream.join('\n') + '\n'); git('add', 'example.txt'); commit()
  applyPatchQueue(dir, [patch], true)
  expect(readFileSync(file, 'utf8')).toBe(['new', ...upstream.slice(1)].join('\n') + '\n')
  commit()
  writeFileSync(file, ['upstream conflict', ...upstream.slice(1)].join('\n') + '\n')
  git('add', 'example.txt'); commit()
  expect(() => applyPatchQueue(dir, [patch], true)).toThrow(/review.*patch/i)
  expect(readFileSync(file, 'utf8')).toContain('<<<<<<<')
})
