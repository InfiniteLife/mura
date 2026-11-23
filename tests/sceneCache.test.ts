import { expect, test } from 'vitest'
import type { ProjectDocument } from '../src/shared/project'
import { SceneCache } from '../src/board/sceneCache'

function document(boardId: string, fileId = boardId): ProjectDocument {
  return { root: 'Project', token: boardId, boardId, project: { id: 'project', format: 'mura-project', version: 1, name: 'Project', boards: [], folders: [] },
    assetVersions: { [fileId]: `${fileId}-v1` }, snapshot: {
      elements: [{ id: `${boardId}-image`, type: 'image', fileId, customData: { sourceWidth: 16, sourceHeight: 16 } }], appState: {},
      files: { [fileId]: { id: fileId, mimeType: 'image/png', created: 1, dataURL: `data:image/png;base64,${fileId}` } },
    } }
}
test('hydrates omitted known images and reuses the editor only for matching contents', () => {
  const cache = new SceneCache(), first = document('a'), second = document('b')
  expect(cache.prepare(first, first.snapshot).reuseEditor).toBe(false)
  expect(cache.knownAssets(first.snapshot.files)).toEqual({ a: 'a-v1' })
  expect(cache.prepare(second, first.snapshot).reuseEditor).toBe(true)
  const resident = { ...second.snapshot, files: { ...first.snapshot.files, ...second.snapshot.files } }
  const warm = cache.prepare({ ...first, snapshot: { ...first.snapshot, files: {} } }, resident)
  expect(warm.document.snapshot.files.a).toEqual(first.snapshot.files.a)
  expect(warm.reuseEditor).toBe(true)
  const changed = document('a'); changed.snapshot.files.a.dataURL += 'changed'; changed.assetVersions!.a = 'a-v2'
  expect(cache.prepare(changed, resident).reuseEditor).toBe(false)
})
test('resets retained images at the byte/board limits, on project changes, and when dimensions are unknown', () => {
  const cache = new SceneCache(3000), a = document('a'), b = document('b')
  cache.prepare(a, a.snapshot)
  expect(cache.prepare(b, a.snapshot).reuseEditor).toBe(false)
  expect(cache.knownAssets({ ...a.snapshot.files, ...b.snapshot.files })).toEqual({ b: 'b-v1' })
  expect(cache.stats.estimatedBytes).toBeLessThanOrEqual(3000)
  const countBound = new SceneCache(100000, 2)
  countBound.prepare(a, a.snapshot); countBound.prepare(b, a.snapshot)
  expect(countBound.prepare(document('c'), b.snapshot).reuseEditor).toBe(false)
  expect(countBound.prepare({ ...a, root: 'Other project' }, a.snapshot).reuseEditor).toBe(false)
  const unknown = document('unknown'); delete unknown.snapshot.elements[0].customData
  countBound.prepare(unknown, a.snapshot)
  expect(countBound.knownAssets(unknown.snapshot.files)).toEqual({})
  countBound.clear(); expect(countBound.knownAssets(a.snapshot.files)).toEqual({})
})
test('never silently supplies a missing or different cached image', () => {
  const cache = new SceneCache(), a = document('a')
  expect(() => cache.prepare({ ...a, snapshot: { ...a.snapshot, files: {} } }, a.snapshot)).toThrow(/missing/i)
  cache.prepare(a, a.snapshot)
  expect(() => cache.prepare({ ...a, assetVersions: { a: 'new-content' }, snapshot: { ...a.snapshot, files: {} } }, a.snapshot)).toThrow(/missing/i)
})

test('large disk-backed originals do not force a remount on every tab, but changed handles still invalidate the editor', () => {
  const cache = new SceneCache(2048, 3)
  const boards = ['a', 'b', 'c'].map(id => {
    const doc = document(id)
    doc.snapshot.files[id].dataURL = 'mura-asset://project/' + id
    doc.snapshot.elements[0].customData = { sourceWidth: 4096, sourceHeight: 4096 }
    return doc
  })
  const [a, b, c] = boards
  cache.prepare(a, a.snapshot)
  expect(cache.prepare(b, a.snapshot).reuseEditor).toBe(true)
  const resident = { ...b.snapshot, files: { ...a.snapshot.files, ...b.snapshot.files } }
  expect(cache.prepare(c, resident).reuseEditor).toBe(true)
  expect(cache.prepare({ ...a, snapshot: { ...a.snapshot, files: {} } }, resident).document.snapshot.files.a).toEqual(a.snapshot.files.a)
  const replaced = { ...a.snapshot.files.a, dataURL: 'mura-asset://project/replaced' }
  expect(cache.prepare({ ...a, snapshot: { ...a.snapshot, files: { a: replaced } } }, resident).reuseEditor).toBe(false)
})

test('switching back resolves archived images omitted from transport and rejects a stale hidden original', () => {
  const cache = new SceneCache(), cover = document('cover'), archived = document('archived'), other = document('other')
  const version = { ...archived.snapshot.elements[0], x: 1, y: 1, width: 16, height: 16, angle: 0 }
  cover.snapshot.elements[0].customData = { sourceWidth: 16, sourceHeight: 16, muraStack: { versions: [version] } }
  Object.assign(cover.snapshot.files, archived.snapshot.files); Object.assign(cover.assetVersions!, archived.assetVersions)
  cache.prepare(cover, cover.snapshot)
  expect(cache.knownAssets(cover.snapshot.files)).toEqual(cover.assetVersions)
  cache.prepare(other, cover.snapshot)
  const warm = { ...cover, snapshot: { ...cover.snapshot, files: {} } }
  expect(cache.prepare(warm, other.snapshot).document.snapshot.files).toEqual(cover.snapshot.files)
  expect(() => cache.prepare({ ...warm, assetVersions: { ...cover.assetVersions, archived: 'changed' } }, other.snapshot)).toThrow(/archived/i)
})

test('switching between empty and one-image stacks keeps their markers and only hydrates real images', () => {
  const cache = new SceneCache(), single = document('single'), empty = document('empty')
  const marker = (collectionId: string) => ({ muraStack: { collectionId, versions: [] } })
  Object.assign(single.snapshot.elements[0].customData!, marker('one'))
  empty.snapshot.elements = [{ type: 'rectangle', id: 'placeholder', customData: marker('none') }]
  empty.snapshot.files = {}; empty.assetVersions = {}
  cache.prepare(single, single.snapshot)
  expect(cache.prepare(empty, single.snapshot).document.snapshot).toEqual(empty.snapshot)
  const warm = { ...single, snapshot: { ...single.snapshot, files: {} } }
  expect(cache.prepare(warm, empty.snapshot).document.snapshot).toEqual(single.snapshot)
})

test('counts newly imported files and does not advertise modified resident contents', () => {
  const cache = new SceneCache(6000), a = document('a'), b = document('b'), imported = document('import')
  cache.prepare(a, a.snapshot)
  expect(cache.knownAssets({ a: { ...a.snapshot.files.a, dataURL: 'different pixels' } })).toEqual({})
  const resident = { ...a.snapshot, files: { ...a.snapshot.files, ...imported.snapshot.files }, elements: [...a.snapshot.elements, ...imported.snapshot.elements] }
  expect(cache.prepare(b, resident).reuseEditor).toBe(false)
  expect(cache.knownAssets({ ...resident.files, ...b.snapshot.files })).toEqual({ b: 'b-v1' })
})

test('applies new board and image budgets at the next switch without dropping current files', () => {
  const cache = new SceneCache(), a = document('a'), b = document('b')
  cache.prepare(a, a.snapshot)
  cache.configure({ boardCount: 1, imageMemoryMiB: 256, fileMemoryMiB: 192, fileCount: 512 })
  expect(cache.knownAssets(a.snapshot.files)).toEqual({ a: 'a-v1' })
  expect(cache.prepare(b, a.snapshot).reuseEditor).toBe(false)
  cache.configure({ boardCount: 10, imageMemoryMiB: 256, fileMemoryMiB: 192, fileCount: 512 })
  expect(cache.prepare(a, b.snapshot).reuseEditor).toBe(true)
  cache.configure({ boardCount: 10, imageMemoryMiB: 0, fileMemoryMiB: 192, fileCount: 512 })
  expect(cache.prepare(b, a.snapshot).reuseEditor).toBe(false)
})

test('inline images and warm project viewports share a budget rather than each claiming the full limit', () => {
  const cache = new SceneCache(4096), a = document('a')
  cache.prepare(a, a.snapshot)
  // 16x16 at 8 bytes per pixel plus the inline original's 23 UTF-16 characters.
  expect(cache.remainingImageBytes).toBe(2002)
  cache.configure({ boardCount: 3, imageMemoryMiB: 0, fileMemoryMiB: 192, fileCount: 512 })
  expect(cache.remainingImageBytes).toBe(0)
})
