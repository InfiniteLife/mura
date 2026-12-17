import { afterEach, expect, test } from 'vitest'
import { mkdtemp, readFile, readdir, rm, writeFile, mkdir, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join, resolve, sep } from 'node:path'
import { createHash } from 'node:crypto'
import { createProject, hasRecovery, openProject, recoverProject } from '../src/main/projectStore'
import { validateElements } from '../src/main/projectFormat'
import { AssetCache } from '../src/main/assetCache'
import type { BoardSnapshot } from '../src/shared/project'
import { boardImageFiles, withoutImageStack } from '../src/shared/imageStack'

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

test('background section preserves originals, annotations and views, rejects stale writes, and backs up the exact target', async () => {
  const { root, local } = await fixture()
  const initial = { ...snapshot(), annotations: [{ id: 'ink', name: 'Notes', hidden: false, locked: true, strokes: [] }] }
  const target = await createProject(root, local, initial)
  const activeId = await target.edit({ type: 'create-board', name: 'Active', folderId: null })
  const active = await openProject(root, local, activeId)
  const before = active.document(), version = await active.savedVersion(target.boardId)
  const addition = { id: 'new', type: 'rectangle', x: 10, y: 220, width: 80, height: 50, angle: 0 }
  const view = join(local, target.project.id + '-' + target.boardId + '.json')
  const viewTime = (await stat(view)).mtimeMs
  const append = (check = () => {}) => active.appendSection(version, [addition], [], check)
  await expect(active.appendSection(await active.savedVersion(activeId), [addition], [], () => {})).rejects.toThrow('active board')
  let checks = 0
  await expect(append(() => { if (++checks > 1) throw Error('revoked') })).rejects.toThrow('revoked')
  expect((await active.savedVersion(target.boardId)).text).toBe(version.text)
  await append()
  await expect(append()).rejects.toThrow('changed outside')
  expect(active.document()).toEqual(before)
  expect((await stat(view)).mtimeMs).toBe(viewTime)
  expect(await readFile(join(root, '.mura-local', target.boardId + '.previous.json'), 'utf8')).toBe(version.text)
  expect((await openProject(root, local, target.boardId)).document().snapshot)
    .toEqual({ ...initial, elements: [...initial.elements, addition] })
})

test('annotation layers survive save and reopen independently of board originals', async () => {
  const { root, local } = await fixture()
  const annotations: import('../src/shared/project').AnnotationLayer[] = [{ id: 'ink', name: 'Corrections', hidden: true, locked: true, strokes: [
    { id: 'line', points: [[10, 20], [14, 26]], color: '#deba81', width: 2 },
  ] }]
  const input = { ...snapshot(), annotations }
  const session = await createProject(root, local, input)
  expect((await openProject(root, local)).document().snapshot).toEqual(input)
  await session.save(snapshot())
  expect((await openProject(root, local)).document().snapshot).toEqual(input)
  await expect(session.save({ ...input, annotations: [annotations[0], annotations[0]] })).rejects.toThrow(/annotation/i)
  expect((await openProject(root, local)).document().snapshot).toEqual(input)
})

function stackedSnapshot() {
  const base = snapshot(), version = { ...base.elements[0], id: 'version-1', fileId: 'earlier', x: 42,
    scale: [1, 1], groupIds: [], opacity: 100, locked: false, seed: 1, updated: 1, status: 'saved',
    fillStyle: 'solid', strokeStyle: 'solid', strokeColor: 'transparent', backgroundColor: 'transparent', roughness: 1, strokeWidth: 1,
    customData: { name: 'Earlier', sourceWidth: 1, sourceHeight: 1, muraGenerationResult: { runId: 'run' } } }
  return { ...base, elements: [{ ...base.elements[0], customData: { name: 'Cover', muraStack: { versions: [version] } } }],
    files: { ...base.files, earlier: { ...base.files.original, id: 'earlier', dataURL: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==' } } }
}

test.each(['rectangle', 'image'])('an explicit %s stack with no archived versions survives save, reopen and project copy', async type => {
  const { root, local } = await fixture(), base = snapshot(), { fileId, ...box } = base.elements[0]
  const customData = { name: 'References', muraStack: { collectionId: 'stable-collection', versions: [] } }
  const element = { ...box, type, ...(type === 'image' ? { fileId } : {}), customData }
  const files = type === 'image' ? base.files : {}, input = { ...base, elements: [element], files }
  const created = await createProject(root, local, input)
  await created.save({ ...input, files: {} })
  const board = JSON.parse(await readFile(join(root, 'boards', `${created.boardId}.json`), 'utf8'))
  expect(board.version).toBe(3)
  expect(Object.keys(board.assets)).toEqual(Object.keys(files))
  expect(await readdir(join(root, 'assets'))).toEqual(type === 'image' ? [`${hash}.png`] : [])
  const doc = (await openProject(root, local)).document()
  expect(doc.snapshot).toEqual(input)
  const copy = await fixture()
  await createProject(copy.root, copy.local, { ...doc.snapshot, files: boardImageFiles(doc.snapshot.elements, base.files) })
  expect((await openProject(copy.root, copy.local)).document().snapshot).toEqual(input)
})

test('copying or duplicating a stack keeps an empty marker but only the visible contents of an image cover', () => {
  const customData = { name: 'Stack', muraStack: { collectionId: 'stack', versions: [] } }
  const empty = { id: 'empty', type: 'rectangle', customData }
  expect(withoutImageStack(empty)).toEqual(empty)
  expect(withoutImageStack({ ...snapshot().elements[0], customData }).customData).toEqual({ name: 'Stack' })
})

test('stacked board autosave, reopen and project copy keep the hidden original and complete image snapshot', async () => {
  const { root, local } = await fixture(), input = stackedSnapshot(), session = await createProject(root, local, input)
  await session.save({ ...input, files: {} })
  const reopened = await openProject(root, local), doc = reopened.document()
  expect(doc.snapshot).toEqual(input)
  expect(reopened.document(doc.assetVersions).snapshot.files).toEqual({})
  const copy = await fixture()
  // The renderer can also hold files retained from another open tab.
  const resident = { ...doc.snapshot.files, unrelated: { ...input.files.original, id: 'unrelated' } }
  const copyFiles = boardImageFiles(doc.snapshot.elements, resident)
  expect(copyFiles).toEqual(input.files)
  expect(() => boardImageFiles(doc.snapshot.elements, { original: input.files.original })).toThrow(/earlier/)
  await createProject(copy.root, copy.local, { ...doc.snapshot, files: copyFiles })
  expect((await openProject(copy.root, copy.local)).document().snapshot).toEqual(input)
  const board = JSON.parse(await readFile(join(root, 'boards', `${session.boardId}.json`), 'utf8'))
  expect(board.version).toBe(3)
  expect(await readFile(join(root, 'assets', `${board.assets.earlier.hash}.png`))).toEqual(Buffer.from(input.files.earlier.dataURL.split(',')[1], 'base64'))
  await session.save({ ...input, annotations: [] })
  expect((await openProject(root, local)).document().snapshot.annotations).toEqual([])
  await session.save({ ...snapshot(), annotations: [] })
  expect(JSON.parse(await readFile(join(root, 'boards', `${session.boardId}.json`), 'utf8')).version).toBe(2)
})

test('invalid stacks and missing archived references cannot replace a valid board or be opened silently', async () => {
  const { root, local } = await fixture(), session = await createProject(root, local, snapshot()), input = stackedSnapshot()
  const path = join(root, 'boards', `${session.boardId}.json`), before = await readFile(path, 'utf8')
  await expect(session.save({ ...input, files: snapshot().files })).rejects.toThrow(/earlier/)
  const version = input.elements[0].customData.muraStack.versions[0], cover = input.elements[0]
  for (const versions of [[], [null], [{ ...version, type: 'rectangle' }], [{ ...version, id: cover.id }], [version, version],
    [{ ...version, isDeleted: true }], [{ ...version, x: Infinity }], [{ ...version, height: 0 }],
    [{ ...version, scale: undefined }], [{ ...version, version: undefined }], [{ ...version, version: 0 }],
    [{ ...version, groupIds: null }], [{ ...version, scale: [0, 1] }], [{ ...version, crop: { width: 0 } }],
    [{ ...version, customData: { muraStack: { versions: [version] } } }]]) {
    const elements = [{ ...cover, customData: { muraStack: { versions } } }]
    await expect(session.save({ ...input, elements } as BoardSnapshot)).rejects.toThrow()
  }
  const { fileId: _unused, ...rect } = { ...cover, type: 'rectangle' }
  for (const [element, stack] of [
    [rect, { versions: [] }], [rect, { collectionId: '', versions: [] }],
    [rect, { collectionId: 'stack', versions: [version] }], [cover, { collectionId: {}, versions: [] }],
    [{ ...rect, fileId: 'fake' }, { collectionId: 'stack', versions: [] }],
    [{ ...rect, type: 'diamond' }, { collectionId: 'stack', versions: [] }],
    [cover, { versions: [{ ...version, customData: { muraStack: { collectionId: 'nested', versions: [] } } }] }],
  ] as const) {
    await expect(session.save({ ...input, elements: [{ ...element, customData: { muraStack: stack } }] })).rejects.toThrow(/stack|archived/i)
  }
  expect(await readFile(path, 'utf8')).toBe(before)
  await session.save(input)
  const invalid = JSON.parse(await readFile(path, 'utf8'))
  delete invalid.elements[0].customData.muraStack.versions[0].scale
  await writeFile(path, JSON.stringify(invalid))
  await expect(openProject(root, local)).rejects.toThrow(/archive|scale/i)
  const damaged = { ...JSON.parse(before), version: 3, elements: input.elements }
  await writeFile(path, JSON.stringify(damaged))
  await expect(openProject(root, local)).rejects.toThrow(/asset/i)
})

test('warm opens omit only exact known assets and still validate external changes', async () => {
  const { root, local } = await fixture(), input = snapshot()
  const created = await createProject(root, local, input), cache = new AssetCache()
  const first = await openProject(root, local, created.boardId, cache), known = first.document().assetVersions!
  expect(first.document(known).snapshot.files).toEqual({})
  expect(first.document({ original: 'stale' }).snapshot.files).toEqual(input.files)
  // Omission affects transport only; saves still own the complete original image.
  await first.save({ ...input, files: {}, appState: { ...input.appState, scrollX: 88 } })
  const warm = await openProject(root, local, created.boardId, cache)
  expect(warm.document().snapshot.files).toEqual(input.files)
  expect(warm.document().snapshot.appState.scrollX).toBe(88)
  expect(cache.stats).toMatchObject({ hits: 1, reads: 1 })
  const path = join(root, 'boards', `${created.boardId}.json`), board = JSON.parse(await readFile(path, 'utf8'))
  board.elements[0].x = 250; await writeFile(path, JSON.stringify(board))
  expect((await openProject(root, local, created.boardId, cache)).document().snapshot.elements[0].x).toBe(250)
  await writeFile(join(root, 'assets', `${hash}.png`), 'damaged original')
  await expect(openProject(root, local, created.boardId, cache)).rejects.toThrow(/integrity/i)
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

test('folders and boards keep identities, independent content and camera across reopening', async () => {
  const { root, local } = await fixture(), first = await createProject(root, local, snapshot())
  const firstId = first.document().boardId
  await first.edit({ type: 'create-folder', name: 'Characters', parentId: null })
  const folder = first.project.folders[0].id
  await first.edit({ type: 'create-folder', name: 'References', parentId: folder })
  const nested = first.project.folders[1].id
  const secondId = await first.edit({ type: 'create-board', name: 'Exploration', folderId: nested })
  const second = await openProject(root, local, secondId)
  expect(second.document().snapshot.elements).toEqual([])
  const input = snapshot(); input.elements[0].x = 99; input.appState.scrollX = 300
  await second.save(input)
  await second.edit({ type: 'rename-board', id: secondId, name: 'Hero' })
  await second.edit({ type: 'move-board', id: secondId, folderId: folder })
  await second.edit({ type: 'rename-folder', id: folder, name: 'Cast' })
  const reopened = await openProject(root, local, firstId)
  expect(reopened.document().snapshot.elements[0].x).toBe(10)
  expect(reopened.document().snapshot.appState.scrollX).toBe(10)
  expect(reopened.project.boards.find(b => b.id === secondId)).toMatchObject({ name: 'Hero', folderId: folder })
  expect(reopened.project.folders[0].name).toBe('Cast')
  expect((await openProject(root, local, secondId)).document().snapshot.appState.scrollX).toBe(300)
})

test('invalid hierarchy changes and external manifest edits do not overwrite the project', async () => {
  const { root, local } = await fixture(), session = await createProject(root, local, snapshot())
  await session.edit({ type: 'create-folder', name: 'Parent', parentId: null })
  const parent = session.project.folders[0].id
  await session.edit({ type: 'create-folder', name: 'Child', parentId: parent })
  const child = session.project.folders[1].id, path = join(root, 'project.json'), before = await readFile(path, 'utf8')
  await expect(session.edit({ type: 'move-folder', id: parent, parentId: child })).rejects.toThrow(/tree/)
  await expect(session.edit({ type: 'create-board', name: '  ', folderId: null })).rejects.toThrow(/name/)
  await expect(openProject(root, local, '../../outside')).rejects.toThrow(/board/i)
  expect(await readFile(path, 'utf8')).toBe(before)
  await writeFile(path, before + ' ')
  await expect(session.edit({ type: 'rename-folder', id: parent, name: 'Changed' })).rejects.toThrow(/outside/)
  expect(await readFile(path, 'utf8')).toBe(before + ' ')
})

test('recovery targets the selected board without changing another board', async () => {
  const { root, local } = await fixture(), first = await createProject(root, local, snapshot())
  const firstPath = join(root, 'boards', `${first.boardId}.json`), before = await readFile(firstPath, 'utf8')
  const secondId = await first.edit({ type: 'create-board', name: 'Second', folderId: null })
  const second = await openProject(root, local, secondId)
  await second.save(snapshot())
  const input = snapshot(); input.elements[0].x = 77; await second.save(input)
  await writeFile(join(root, 'boards', `${secondId}.json`), '{broken')
  expect(await hasRecovery(root, secondId)).toBe(true)
  const recovered = await recoverProject(root, local, secondId)
  expect(recovered.boardId).toBe(secondId)
  expect(recovered.document().snapshot.elements[0].x).toBe(10)
  expect(await readFile(firstPath, 'utf8')).toBe(before)
})
