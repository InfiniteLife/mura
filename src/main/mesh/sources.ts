import { createHash, randomUUID } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { copyFile, lstat, mkdir, realpath, rename, rm } from 'node:fs/promises'
import { basename, dirname, extname, isAbsolute, join } from 'node:path'
import { atomicWrite, optionalText } from '../projectStore'
import { stableJSON } from '../projectFormat'
import { meshHash, meshId, meshPolicy, type MeshIndex, type MeshPolicy, type MeshSource } from '../../shared/mesh'

export async function regular(path: string) {
  const info = await lstat(path)
  if (!info.isFile() || info.isSymbolicLink()) throw new Error('Mesh source must be a regular, non-linked file: ' + basename(path))
  return info
}
export async function fileDigest(path: string) {
  await regular(path)
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(path)) hash.update(chunk)
  return hash.digest('hex')
}
const missing = (e: unknown) => (e as NodeJS.ErrnoException).code === 'ENOENT'
export async function checkedAssets(root: string) {
  const dir = join(root, 'assets'), stat = await lstat(dir)
  if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error('Invalid project assets directory')
  return dir
}
export async function copyOriginal(root: string, source: string, entry: MeshSource) {
  const assets = await checkedAssets(root), dest = join(assets, entry.hash + '.' + entry.kind)
  const existing = await fileDigest(dest).catch(e => { if (!missing(e)) throw e; return null })
  if (existing) {
    if (existing !== entry.hash) throw new Error('Existing mesh copy is damaged: ' + entry.name)
    if (await fileDigest(source) !== entry.hash) throw new Error('Mesh changed before copying: ' + entry.name)
    return
  }
  const temp = join(assets, '.mura-' + randomUUID() + '.tmp')
  try {
    await regular(source); await copyFile(source, temp)
    if (await fileDigest(temp) !== entry.hash) throw new Error('Mesh changed while copying: ' + entry.name)
    await rename(temp, dest)
  } finally { await rm(temp, { force: true }) }
}
export async function readMeshIndex(root: string): Promise<MeshIndex> {
  const raw = await optionalText(join(root, 'mesh-sources.json'))
  if (raw === null) return { version: 1, mode: 'link', sources: {} }
  const v: MeshIndex = JSON.parse(raw)
  if (!v || v.version !== 1 || !['link','copy'].includes(v.mode) || !v.sources || typeof v.sources !== 'object' || Array.isArray(v.sources)) throw new Error('Invalid mesh source index')
  for (const [id,s] of Object.entries(v.sources)) {
    if (!s || !meshId(id) || s.id !== id || !['link','copy'].includes(s.location) || !meshPolicy(s.policy) ||
      !['blend','glb'].includes(s.kind) || !meshHash(s.hash) || typeof s.name !== 'string' || !s.name || s.name.length > 255) throw new Error('Invalid mesh source metadata')
  }
  return v
}
export class MeshSources {
  readonly grantsDir: string
  constructor(readonly root: string, projectId: string, profile: string) {
    this.grantsDir = join(profile, 'mesh-grants', createHash('sha256').update(root + ':' + projectId).digest('hex'))
  }
  index() { return readMeshIndex(this.root) }
  async entry(id: string) {
    const index = await this.index()
    if (!meshId(id) || !Object.hasOwn(index.sources, id)) throw new Error('Unknown mesh source')
    return index.sources[id]
  }
  async grant(id: string, path: string) {
    if (!meshId(id)) throw new Error('Invalid mesh identity')
    await mkdir(this.grantsDir, { recursive: true })
    await atomicWrite(join(this.grantsDir, id), JSON.stringify(await realpath(path)))
  }
  private async grantedPath(id: string): Promise<string | null> {
    if (!meshId(id)) throw new Error('Invalid mesh identity')
    const text = await optionalText(join(this.grantsDir, id))
    if (text === null) return null
    const path: unknown = JSON.parse(text)
    if (typeof path !== 'string' || !isAbsolute(path)) throw new Error('Invalid saved mesh link. Locate source again.')
    return path
  }
  async pickerStart(id: string) {
    // This is only a dialog hint. It never grants access to a missing or replaced file.
    const path = await this.grantedPath(id).catch(() => null)
    if (path) {
      if ((await lstat(path).catch(() => null))?.isFile()) return path
      const folder = dirname(path)
      if ((await lstat(folder).catch(() => null))?.isDirectory()) return folder
    }
    return this.root
  }
  async external(id: string): Promise<string> {
    const path = await this.grantedPath(id)
    if (!path) throw new Error('Missing mesh link. Use Locate source on this computer.')
    await regular(path)
    if ((await realpath(path)) !== path) throw new Error('Mesh link target changed. Locate source again.')
    return path
  }
  async path(id: string) {
    const entry = await this.entry(id)
    return entry.location === 'link' ? this.external(id) : join(await checkedAssets(this.root), entry.hash + '.' + entry.kind)
  }
  async commit(before: MeshIndex, next: MeshIndex) {
    if (stableJSON(await this.index()) !== stableJSON(before)) throw new Error('Mesh sources changed. Retry the operation.')
    await atomicWrite(join(this.root, 'mesh-sources.json'), stableJSON(next))
  }
  async add(path: string, policy: MeshPolicy, hash: string, portable: boolean) {
    if (!meshPolicy(policy) || !meshHash(hash)) throw new Error('Invalid mesh import')
    await regular(path); path = await realpath(path)
    const kind = extname(path).slice(1).toLowerCase()
    if (kind !== 'glb' && kind !== 'blend') throw new Error('Choose a .glb or .blend file')
    const before = await this.index(), location = policy === 'follow' ? before.mode : policy
    for (const e of Object.values(before.sources)) {
      if (e.location === 'link' && e.policy === policy && e.location === location && await this.external(e.id).catch(() => '') === path) {
        if (e.hash === hash) return e
        const updated = { ...e, hash }
        await this.commit(before, { ...before, sources: { ...before.sources, [e.id]: updated } })
        return updated
      }
    }
    const entry: MeshSource = { id: randomUUID(), kind, hash, name: basename(path), location, policy }
    if (location === 'copy') {
      if (!portable) throw new Error('Pack external Blender resources before copying this file.')
      await copyOriginal(this.root, path, entry)
    }
    await this.grant(entry.id, path)
    await this.commit(before, { ...before, sources: { ...before.sources, [entry.id]: entry } })
    return entry
  }
}
