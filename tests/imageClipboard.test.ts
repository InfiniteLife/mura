import { afterEach, expect, test, vi } from 'vitest'
import { mkdtemp, readFile, rm, readdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { prepareImageSelection, registerImageClipboardIpc } from '../src/main/imageClipboard'
import { imageSelectionClipboardType, type ImageSelection } from '../src/shared/imageClipboard'

const ipc = vi.hoisted(() => ({ handler: undefined as undefined | ((...args: any[]) => Promise<void>), write: vi.fn() }))
vi.mock('electron', () => ({ clipboard: { write: ipc.write }, ClipboardItem: class { constructor(readonly data: unknown) {} }, ipcMain: { handle: (_name: string, handler: typeof ipc.handler) => { ipc.handler = handler } } }))
const roots: string[] = []
async function temp() { const root = await mkdtemp(join(tmpdir(), 'mura-copy-test-')); roots.push(root); return root }
afterEach(async () => {
  for (const path of roots.splice(0)) {
    if (!resolve(path).startsWith(resolve(tmpdir()) + sep) || !basename(path).startsWith('mura-copy-test-')) throw new Error('Unexpected test path')
    await rm(path, { recursive: true, force: true })
  }
  ipc.write.mockClear()
})
function selection(names = ['Study.png', 'study.PNG', '../CON.png']): ImageSelection {
  const bytes = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==', 'base64')
  return {
    elements: names.map((name, i) => ({ id: `image-${i}`, type: 'image', x: i * 100, y: 0, width: 100, height: 100, angle: 0, fileId: 'original', frameId: 'outside-frame', customData: { name } })),
    files: { original: { id: 'original', mimeType: 'image/png', dataURL: `data:image/png;base64,${bytes.toString('base64')}`, created: 1 } },
  }
}

test('separate copies preserve original bytes, use safe unique names and reuse the same temporary exports', async () => {
  const root = await temp(), input = selection(), original = structuredClone(input)
  const output = await prepareImageSelection(root, input), paths = output.uris.split('\r\n').map(uri => fileURLToPath(uri))
  expect(paths.map(path => basename(path))).toEqual(['Study.png', 'study (2).png', 'Image-CON.png'])
  for (const path of paths) {
    expect(resolve(path).startsWith(resolve(root) + sep)).toBe(true)
    expect(await readFile(path)).toEqual(Buffer.from(input.files.original.dataURL.split(',')[1], 'base64'))
  }
  expect(await prepareImageSelection(root, input)).toEqual(output)
  expect(await readdir(root)).toHaveLength(1)
  const scene = JSON.parse(output.scene)
  expect(scene.elements.map((image: { frameId: unknown }) => image.frameId)).toEqual([null, null, null])
  expect(scene.hashes).toHaveLength(3)
  expect(scene.files).toEqual(input.files)
  expect(input).toEqual(original)
})

test('invalid/missing assets and mixed selections fail before any exports are created', async () => {
  const root = await temp(), missing = selection(), malformed = selection(), mixed = selection()
  missing.elements[1].fileId = 'missing'
  malformed.files.original.dataURL = 'file:///C:/private.png'
  mixed.elements[1].type = 'rectangle'
  for (const input of [missing, malformed, mixed]) await expect(prepareImageSelection(root, input)).rejects.toThrow()
  expect(await readdir(root)).toEqual([])
})

test('copies only visible images, leaving stack history and its originals on the board', async () => {
  const root = await temp(), input = selection(), hidden = { ...input.elements[0], id: 'hidden', fileId: 'hidden-file',
    scale: [1, 1], groupIds: [], isDeleted: false, locked: false, version: 1, versionNonce: 1, seed: 1, updated: 1,
    opacity: 100, status: 'saved', fillStyle: 'solid', strokeStyle: 'solid', strokeColor: 'transparent', backgroundColor: 'transparent', roughness: 1, strokeWidth: 1 }
  input.elements[0].customData = { name: 'Current.png', muraStack: { versions: [hidden] } }
  input.files['hidden-file'] = { ...input.files.original, id: 'hidden-file' }
  const original = structuredClone(input), scene = JSON.parse((await prepareImageSelection(root, input)).scene)
  expect(scene.elements[0].customData).toEqual({ name: 'Current.png' })
  expect(Object.keys(scene.files)).toEqual(['original'])
  expect(input).toEqual(original)
})

test('asset IDs remain data keys even when they match JavaScript object properties', async () => {
  const input = selection(), file = input.files.original
  input.files = Object.fromEntries([['__proto__', { ...file, id: '__proto__' }]])
  for (const image of input.elements) image.fileId = '__proto__'
  const result = JSON.parse((await prepareImageSelection(await temp(), input)).scene)
  expect(Object.hasOwn(result.files, '__proto__')).toBe(true)
  expect(result.files.__proto__.dataURL).toBe(file.dataURL)
})

test('trusted IPC writes only main-authored file URIs and private scene data, never arbitrary clipboard formats', async () => {
  const root = await temp(), trusted = vi.fn()
  registerImageClipboardIpc(root, trusted)
  await ipc.handler!({}, { ...selection(), 'text/uri-list': 'file:///C:/private.txt' })
  expect(trusted).toHaveBeenCalledOnce()
  const data = ipc.write.mock.calls[0][0][0].data
  expect(Object.keys(data)).toEqual(['text/uri-list', imageSelectionClipboardType])
  expect(data['text/uri-list']).not.toContain('private.txt')
  expect(data).not.toHaveProperty('text/plain')
  registerImageClipboardIpc(root, () => { throw new Error('Untrusted desktop request') })
  await expect(ipc.handler!({}, selection())).rejects.toThrow('Untrusted')
  expect(ipc.write).toHaveBeenCalledOnce()
})
