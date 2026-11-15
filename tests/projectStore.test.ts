import { afterEach, expect, test } from 'vitest'
import { mkdtemp, readFile, readdir, rm, writeFile, mkdir, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join, resolve, sep } from 'node:path'
import { createHash } from 'node:crypto'
import { createProject, hasRecovery, openProject, recoverProject } from '../src/main/projectStore'
import { validateElements } from '../src/main/projectFormat'

const roots: string[] = []
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=', 'base64')
const hash = createHash('sha256').update(png).digest('hex')
const snapshot = () => ({
  elements: [{ id: 'image-1', type: 'image', x: 10, y: 20, width: 100, height: 100, angle: 0, version: 1, versionNonce: 42, fileId: 'original', isDeleted: false }],
  files: { original: { id: 'original', mimeType: 'image/png', created: 1, dataURL: `data:image/png;base64,${png.toString('base64')}` } },
  appState: { viewBackgroundColor: '#ffffff', scrollX: 10, scrollY: 20, zoom: { value: 1 }, theme: 'dark' },
})
async function fixture() {
  const dir = await mkdtemp(join(tmpdir(), 'mura-project-test-')); roots.push(dir)
  return { root: join(dir, 'Project'), local: join(dir, 'preferences') }
}
afterEach(async () => {
  for (const root of roots.splice(0)) {
    if (!resolve(root).startsWith(resolve(tmpdir()) + sep) || !basename(root).startsWith('mura-project-test-')) throw new Error('Unexpected fixture root')
    await rm(root, { recursive: true, force: true })
  }
})

test('project roundtrip preserves originals and separates Git content from camera state', async () => {
  const { root, local } = await fixture(), input = snapshot()
  const session = await createProject(root, local, input)
  const manifest = JSON.parse(await readFile(join(root, 'project.json'), 'utf8'))
  const path = join(root, 'boards', `${manifest.boards[0].id}.json`)
  const text = await readFile(path, 'utf8'), board = JSON.parse(text)
  expect(text).not.toContain('data:image'); expect(text).not.toContain('scrollX')
  expect(board.elements).toEqual(input.elements)
  expect(await readFile(join(root, 'assets', `${hash}.png`))).toEqual(png)
  expect(await readFile(join(root, '.gitignore'), 'utf8')).toContain('/.mura-local/')
  const opened = await openProject(root, local)
  expect(opened.document().snapshot).toEqual(input)
  expect(opened.document().project.id).toBe(session.document().project.id)
  const before = (await stat(path)).mtimeMs
  await session.save({ ...input, appState: { ...input.appState, scrollX: 90 } })
  expect(await readFile(path, 'utf8')).toBe(text)
  expect((await stat(path)).mtimeMs).toBe(before)
  expect((await openProject(root, local)).document().snapshot.appState.scrollX).toBe(90)
})

test('changed board keeps a recoverable previous version and no-op saves do not rotate it', async () => {
  const { root, local } = await fixture(), session = await createProject(root, local, snapshot())
  const input = snapshot(); input.elements[0].x = 77
  await session.save(input); await session.save(input)
  const id = session.document().boardId, file = join(root, 'boards', `${id}.json`)
  await writeFile(file, '{broken')
  await expect(openProject(root, local)).rejects.toThrow(/board/i)
  const restored = await recoverProject(root, local)
  expect(restored.document().snapshot.elements[0].x).toBe(10)
  const recoveryFiles = await readdir(join(root, '.mura-local'))
  const damaged = recoveryFiles.find(name => name.startsWith(`${id}.damaged-`))!
  expect(await readFile(join(root, '.mura-local', damaged), 'utf8')).toBe('{broken')
})

test('refuses to overwrite an externally changed board', async () => {
  const { root, local } = await fixture(), session = await createProject(root, local, snapshot())
  const path = join(root, 'boards', `${session.document().boardId}.json`)
  await writeFile(path, 'external edit')
  await expect(session.save(snapshot())).rejects.toThrow(/changed outside Mura/i)
  expect(await readFile(path, 'utf8')).toBe('external edit')
})

test('rejects missing media, unsupported versions, unsafe board IDs and nonempty destinations', async () => {
  const { root, local } = await fixture(), session = await createProject(root, local, snapshot())
  await expect(createProject(root, local, snapshot())).rejects.toThrow(/empty/i)
  await rm(join(root, 'assets', `${hash}.png`))
  await expect(openProject(root, local)).rejects.toThrow(/asset/i)
  const manifest = JSON.parse(await readFile(join(root, 'project.json'), 'utf8'))
  await writeFile(join(root, 'project.json'), JSON.stringify({ ...manifest, version: 999 }))
  await expect(openProject(root, local)).rejects.toThrow(/version/i)
  manifest.boards[0].id = '../../outside'
  await writeFile(join(root, 'project.json'), JSON.stringify(manifest))
  await expect(openProject(root, local)).rejects.toThrow(/board/i)
  expect(session.document().boardId).not.toContain('/')
})

test('failed replacement leaves the prior board intact and does not acknowledge a save', async () => {
  const { root, local } = await fixture(), session = await createProject(root, local, snapshot())
  const path = join(root, 'boards', `${session.document().boardId}.json`), before = await readFile(path, 'utf8')
  // A blocked recovery path is a real filesystem failure before board replacement.
  const backup = join(root, '.mura-local', `${session.document().boardId}.previous.json`)
  await mkdir(backup)
  const input = snapshot(); input.elements[0].x = 99
  await expect(session.save(input)).rejects.toThrow()
  expect(await readFile(path, 'utf8')).toBe(before)
  expect(session.document().snapshot.elements[0].x).toBe(10)
})

test('semantic scene corruption is rejected before open and remains explicitly recoverable', async () => {
  const { root, local } = await fixture(), session = await createProject(root, local, snapshot())
  const input = snapshot(); input.elements[0].x = 77; await session.save(input)
  const path = join(root, 'boards', `${session.document().boardId}.json`)
  const broken = JSON.parse(await readFile(path, 'utf8')); broken.elements[0].boundElements = { bad: true }
  await writeFile(path, JSON.stringify(broken))
  await expect(openProject(root, local)).rejects.toThrow(/boundElements/)
  expect(await hasRecovery(root)).toBe(true)
  expect(session.document().snapshot.elements[0].x).toBe(77)
  expect((await recoverProject(root, local)).document().snapshot.elements[0].x).toBe(10)
})

test('rejects malformed supported structure while preserving unknown extension data', () => {
  const image = snapshot().elements[0]
  const invalid = [
    { boundElements: [null] }, { groupIds: {} }, { boundElementIds: {} }, { link: {} },
    { scale: {} }, { crop: { width: 1 } }, { isDeleted: 'false' },
    { type: 'text', text: 'Hello', font: {} },
    { type: 'arrow', points: [[0, 0], [10, 10]], startBinding: { elementId: 'a', fixedPoint: {} } },
    { type: 'arrow', points: [[0, 0], [10, 10]], fixedSegments: {} },
    { type: 'freedraw', points: [[0, 0]], pressures: {} },
  ]
  for (const fields of invalid) expect(() => validateElements([{ ...image, ...fields }]), JSON.stringify(fields)).toThrow()
  const elements = [{ ...image, customData: { future: ['preserved'] }, futureField: { keep: true } }]
  const before = structuredClone(elements); validateElements(elements); expect(elements).toEqual(before)
})

test('same-byte asset with changed MIME materializes its newly referenced extension', async () => {
  const { root, local } = await fixture(), session = await createProject(root, local, snapshot())
  const input = snapshot(); input.files.original.mimeType = 'image/jpeg'
  input.files.original.dataURL = `data:image/jpeg;base64,${png.toString('base64')}`
  await session.save(input)
  expect((await openProject(root, local)).document().snapshot.files.original.dataURL).toBe(input.files.original.dataURL)
  expect(await readFile(join(root, 'assets', `${hash}.jpg`))).toEqual(png)
})
