import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, rm } from 'node:fs/promises'
import { basename, extname, join } from 'node:path'
import { atomicWrite, optionalText } from '../projectStore'
import { fileDigest, regular } from './sources'
import { convertBlend } from './blender'
import { meshHash } from '../../shared/mesh'

const extensions = new Set(['KHR_materials_unlit','KHR_materials_clearcoat','KHR_materials_ior','KHR_materials_sheen','KHR_materials_specular',
  'KHR_materials_emissive_strength','KHR_materials_transmission','KHR_materials_volume','KHR_materials_iridescence','KHR_materials_anisotropy',
  'KHR_mesh_quantization','KHR_texture_transform','KHR_lights_punctual','EXT_texture_webp','EXT_mesh_gpu_instancing','EXT_meshopt_compression'])
export function validateGLB(bytes: Buffer) {
  const bad = () => new Error('Invalid or incomplete GLB file')
  if (bytes.length < 20 || bytes.toString('ascii',0,4) !== 'glTF' || bytes.readUInt32LE(4) !== 2 ||
    bytes.readUInt32LE(8) !== bytes.length || bytes.toString('ascii',16,20) !== 'JSON') throw bad()
  let offset = 12
  while (offset < bytes.length) {
    if (offset + 8 > bytes.length) throw bad()
    const len = bytes.readUInt32LE(offset)
    if (len % 4 || offset + 8 + len > bytes.length) throw bad()
    offset += 8 + len
  }
  const json = JSON.parse(bytes.toString('utf8',20,20 + bytes.readUInt32LE(12)))
  if (json?.asset?.version !== '2.0') throw bad()
  for (const ext of json.extensionsRequired ?? []) if (!extensions.has(ext)) throw new Error('Unsupported required mesh extension: ' + ext)
  let decoded = 0
  for (const view of json.bufferViews ?? []) {
    const packed = view.extensions?.EXT_meshopt_compression ?? view.extensions?.KHR_meshopt_compression
    if (!packed) continue
    const { count, byteStride } = packed
    if (!Number.isSafeInteger(count) || count < 1 || !Number.isSafeInteger(byteStride) || byteStride < 1 ||
        byteStride > 256 || count * byteStride !== view.byteLength) throw bad()
    decoded += view.byteLength
    if (decoded > 512 * 1024 * 1024) throw new Error('Compressed mesh is too large to preview.')
  }
  for (const asset of [...(json.images ?? []), ...(json.buffers ?? [])]) {
    if (asset.uri !== undefined && (typeof asset.uri !== 'string' || !/^data:(?:image\/(?:png|jpeg|webp)|application\/(?:octet-stream|gltf-buffer));base64,/i.test(asset.uri))) throw new Error('External mesh resources are not supported. Export a self-contained GLB.')
  }
}
async function stamp(path: string) {
  const s = await regular(path)
  return [s.dev, s.ino, s.size, s.mtimeMs, s.ctimeMs].join(':')
}
type Prepared = { glb: Buffer; revision: string; portable: boolean }
export class MeshPreparer {
  private tail: Promise<unknown> = Promise.resolve()
  private pending = new Map<string, Promise<Prepared>>()
  private controller = new AbortController()
  constructor(private profile: string, private script = '') {}
  private dir(path: string) { return join(this.profile, 'mesh-previews-v1', createHash('sha256').update(path).digest('hex')) }
  async changed(path: string, revision: string) {
    const fingerprint = await stamp(path), meta = await this.metadata(path)
    return meta?.stamp !== fingerprint || meta?.revision !== revision
  }
  async stillPrepared(path: string, revision: string) {
    const info = await this.metadata(path)
    if (info?.revision !== revision) return false
    const before = await stamp(path)
    if (info.stamp === before) return true
    // A Windows file can acquire a new native stamp without a new Blender save.
    return await fileDigest(path) === revision && await stamp(path) === before
  }
  private async metadata(path: string): Promise<{ stamp: string; revision: string; previewHash?: string } | null> {
    const value = await optionalText(join(this.dir(path),'state.json'))
    try { return value && JSON.parse(value) || null } catch { return null }
  }
  read(path: string, signal?: AbortSignal) {
    const current = !signal && this.pending.get(path)
    if (current) return current
    const cancellation = signal ? AbortSignal.any([signal, this.controller.signal]) : this.controller.signal
    const task = this.tail.then(() => this.prepare(path, cancellation)).finally(() => { if (!signal) this.pending.delete(path) })
    if (!signal) this.pending.set(path, task)
    this.tail = task.catch(() => {}); return task
  }
  stop() { this.controller.abort() }
  private async prepare(path: string, signal: AbortSignal): Promise<Prepared> {
    signal.throwIfAborted()
    let start = await stamp(path)
    const dir = this.dir(path)
    // Windows can change file metadata on first access without changing content.
    async function verifyStable(expected: string) {
      const end = await stamp(path)
      if (end === start) return
      if (await fileDigest(path) !== expected || await stamp(path) !== end) throw new Error('Mesh changed while reading ' + basename(path) + '. Refresh again.')
      start = end
    }
    await mkdir(dir, { recursive: true })
    const blend = extname(path).toLowerCase() === '.blend'
    const info = await this.metadata(path)
    let glb: Buffer, revision: string, previewHash: string | undefined
    if (blend) {
      revision = info?.stamp === start && meshHash(info.revision) ? info.revision : await fileDigest(path)
      const cached = info?.revision === revision && meshHash(info.previewHash) ?
        await readFile(join(dir,info.previewHash + '.glb'), {signal}).catch(() => null) : null
      signal.throwIfAborted()
      if (cached && info && createHash('sha256').update(cached).digest('hex') === info.previewHash) {
        glb = cached; revision = info.revision; previewHash = info.previewHash
      }
      else {
        const temp = join(dir, randomUUID() + '.glb')
        try {
          await convertBlend(this.script, path, temp, signal)
          glb = await readFile(temp, {signal}); validateGLB(glb)
          await verifyStable(revision)
          previewHash = createHash('sha256').update(glb).digest('hex')
          await rename(temp, join(dir,previewHash + '.glb'))
        } finally { await rm(temp, { force: true }) }
      }
    } else {
      glb = await readFile(path,{signal}); revision = createHash('sha256').update(glb).digest('hex')
    }
    validateGLB(glb)
    await verifyStable(revision)
    signal.throwIfAborted()
    if (info?.stamp !== start || info.revision !== revision || info.previewHash !== previewHash) {
      await atomicWrite(join(dir,'state.json'), JSON.stringify({ stamp: start, revision, previewHash }))
      if (meshHash(info?.previewHash) && info.previewHash !== previewHash)
        await rm(join(dir,info.previewHash + '.glb'),{force:true}).catch(() => {})
    }
    return { glb, revision, portable: true }
  }
}
