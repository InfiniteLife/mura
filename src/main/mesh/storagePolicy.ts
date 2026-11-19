import { type MeshIndex, type MeshMode, type MeshPolicy, type MeshSource } from '../../shared/mesh'
import { MeshSources, copyOriginal, fileDigest } from './sources'

export const collecting = (index: MeshIndex, mode: MeshMode, pins: boolean) => Object.values(index.sources).filter(s =>
  mode === 'copy' && s.location === 'link' && (s.policy !== 'link' || pins))
type Check = (s: MeshSource, path: string) => Promise<void>
export async function changeStorage(store: MeshSources, before: MeshIndex, mode: MeshMode, pins: boolean, check?: Check) {
  const next = structuredClone(before); next.mode = mode
  for (const src of collecting(before, mode, pins)) {
    const path = await store.path(src.id)
    await check?.(src, path)
    if (await fileDigest(path) !== src.hash) throw new Error('Refresh this changed mesh before copying: ' + src.name)
    await copyOriginal(store.root, path, src)
    next.sources[src.id].location = 'copy'
    if (src.policy === 'link') next.sources[src.id].policy = 'follow'
  }
  await store.commit(before, next)
}
export async function setPolicy(store: MeshSources, id: string, policy: MeshPolicy, choose: () => Promise<string | null>, check: Check) {
  const before = await store.index(), src = await store.entry(id), next = structuredClone(before)
  const target = next.sources[id]
  if (src.location === 'link' && (policy === 'copy' || policy === 'follow' && before.mode === 'copy')) {
    const path = await store.path(id); await check(src, path)
    await copyOriginal(store.root, path, src); target.location = 'copy'
  } else if (src.location === 'copy' && policy === 'link') {
    const path = await choose()
    if (!path) return
    if (!path.toLowerCase().endsWith('.' + src.kind) || await fileDigest(path) !== src.hash) throw new Error('Choose the matching external original for ' + src.name)
    await store.grant(id, path); target.location = 'link'
  }
  target.policy = policy; await store.commit(before, next)
}
