import { randomUUID, createHash } from 'node:crypto'
import { mkdtemp, mkdir, readFile, realpath, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, test } from 'vitest'
import { MeshSources } from '../src/main/mesh/sources'
import { changeStorage, setPolicy } from '../src/main/mesh/storagePolicy'
import { copyBoardMeshes } from '../src/main/mesh/portableBoard'
import { validateBoard } from '../src/main/projectFormat'

const roots: string[] = []
afterEach(async () => { for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true }) })
async function setup() {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'mura-mesh-'))); roots.push(root)
  await mkdir(join(root, 'assets'))
  const bytes = Buffer.from('original bytes'), hash = createHash('sha256').update(bytes).digest('hex')
  const a = join(root, 'a.glb'), b = join(root, 'b.glb')
  await writeFile(a, bytes); await writeFile(b, bytes)
  return { root, bytes, hash, a, b, store: new MeshSources(root, randomUUID(), join(root, 'profile')) }
}
test('independent external sources with identical content do not collapse to one link', async () => {
  const { store, a, b, hash } = await setup()
  const first = await store.add(a, 'follow', hash, true), second = await store.add(b, 'follow', hash, true)
  expect(first.id).not.toBe(second.id)
  expect(first.location).toBe('link')
  expect((await store.add(a, 'follow', hash, true)).id).toBe(first.id)
  expect(await store.path(first.id)).toBe(a)
})
test('copies survive source deletion and deduplicate physical bytes', async () => {
  const { store, root, a, b, bytes, hash } = await setup()
  const first = await store.add(a, 'copy', hash, true), second = await store.add(b, 'copy', hash, true)
  await rm(a); await rm(b)
  expect(await store.path(first.id)).toBe(join(root, 'assets', hash + '.glb'))
  expect(await readFile(await store.path(second.id))).toEqual(bytes)
})
test('mesh markers require version 4 and refuse malformed camera data', () => {
  const id = randomUUID(), mesh = { sourceId: randomUUID(), posterRevision: 'a'.repeat(64), shading: 'material' }
  const elem = { id: 'card', type: 'image', x: 0, y: 0, width: 200, height: 200, angle: 0, fileId: 'poster', customData: { muraMesh: mesh } }
  const board = { format: 'mura-board', version: 4, id, elements: [elem], assets: { poster: { hash: 'a'.repeat(64), mimeType: 'image/png', created: 1 } }, viewBackgroundColor: '#fff' }
  expect(() => validateBoard(board, id)).not.toThrow()
  expect(() => validateBoard({ ...board, version: 3 }, id)).toThrow(/mesh/i)
  expect(() => validateBoard({ ...board, elements: [{ ...elem, customData: { muraMesh: { ...mesh, camera: { target: [0] } } } }] }, id)).toThrow(/camera/i)
})
test('collect keeps pinned links unless included; copy to link never redirects existing copies', async () => {
  const { store, a, b, hash } = await setup()
  const first = await store.add(a, 'follow', hash, true), pinned = await store.add(b, 'link', hash, true)
  const before = await store.index()
  await changeStorage(store, before, 'copy', false)
  expect((await store.entry(first.id)).location).toBe('copy')
  expect((await store.entry(pinned.id)).location).toBe('link')
  await changeStorage(store, await store.index(), 'link', false)
  expect((await store.entry(first.id)).location).toBe('copy')
  await changeStorage(store, await store.index(), 'copy', true)
  expect(await store.entry(pinned.id)).toMatchObject({ policy: 'follow', location: 'copy' })
})
test('a missing link leaves project setting and source entries unchanged', async () => {
  const { store, a, b, hash } = await setup()
  await store.add(a, 'follow', hash, true); await store.add(b, 'follow', hash, true)
  const before = await store.index(); await rm(b)
  await expect(changeStorage(store, before, 'copy', false)).rejects.toThrow()
  expect(await store.index()).toEqual(before)
})
test('a preexisting copy cannot hide changes in the linked original being collected', async () => {
  const { store, a, b, hash } = await setup()
  await store.add(a, 'copy', hash, true)
  const linked = await store.add(b, 'link', hash, true)
  await writeFile(b, 'new work in progress')
  await expect(setPolicy(store, linked.id, 'copy', async () => null, async () => {})).rejects.toThrow(/changed/i)
  expect((await store.entry(linked.id)).location).toBe('link')
})
test('portable board copies only referenced sources, independent of original link and policy', async () => {
  const { root, store, a, b, hash, bytes } = await setup()
  const source=await store.add(a,'link',hash,true), unused=await store.add(b,'link',hash,true)
  const dest=join(root,'new-project');await mkdir(join(dest,'assets'),{recursive:true})
  const card = {sourceId:source.id,posterRevision:hash}
  await expect(copyBoardMeshes(store,[card,{...card,posterRevision:'0'.repeat(64)}],dest,async()=>{})).rejects.toThrow(/refresh/i)
  await copyBoardMeshes(store,[card],dest,async()=>{})
  await rm(a)
  const copy=new MeshSources(dest,randomUUID(),join(root,'other-profile')), entry=await copy.entry(source.id)
  expect(entry.location).toBe('copy');expect(entry.policy).toBe('follow')
  expect(await readFile(await copy.path(entry.id))).toEqual(bytes)
  expect((await copy.index()).sources[unused.id]).toBeUndefined()
  expect((await store.entry(source.id)).policy).toBe('link')
})
