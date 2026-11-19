import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, rm } from 'node:fs/promises'
import { basename, extname, join } from 'node:path'
import { atomicWrite, optionalText } from '../projectStore'
import { fileDigest, regular } from './sources'
import { convertBlend } from './blender'

const extensions = new Set(['KHR_materials_unlit','KHR_materials_clearcoat','KHR_materials_ior','KHR_materials_sheen','KHR_materials_specular',
  'KHR_materials_emissive_strength','KHR_materials_transmission','KHR_materials_volume','KHR_materials_iridescence','KHR_materials_anisotropy',
  'KHR_mesh_quantization','KHR_texture_transform','KHR_lights_punctual','EXT_texture_webp','EXT_mesh_gpu_instancing'])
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
  private async metadata(path: string): Promise<{ stamp: string; revision: string } | null> {
    const value = await optionalText(join(this.dir(path),'state.json'))
    try { return value && JSON.parse(value) || null } catch { return null }
  }
  read(path: string) {
    const current = this.pending.get(path)
    if (current) return current
    const task = this.tail.then(() => this.prepare(path)).finally(() => this.pending.delete(path))
    this.pending.set(path, task); this.tail = task.catch(() => {}); return task
  }
  stop() { this.controller.abort() }
  private async prepare(path: string): Promise<Prepared> {
    this.controller.signal.throwIfAborted()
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
    const blend = extname(path).toLowerCase() === '.blend', out = join(dir, 'preview.glb')
    const info = await this.metadata(path)
    let glb: Buffer, revision: string
    if (blend) {
      const cached = info?.stamp === start ? await readFile(out).catch(() => null) : null
      if (cached && info) { glb = cached; revision = info.revision }
      else {
        revision = await fileDigest(path)
        const temp = join(dir, randomUUID() + '.glb')
        try {
          await convertBlend(this.script, path, temp, this.controller.signal)
          glb = await readFile(temp); validateGLB(glb)
          await verifyStable(revision)
          await rename(temp, out)
        } finally { await rm(temp, { force: true }) }
      }
    } else {
      glb = await readFile(path); revision = createHash('sha256').update(glb).digest('hex')
    }
    validateGLB(glb)
    await verifyStable(revision)
    if (info?.stamp !== start || info.revision !== revision) await atomicWrite(join(dir,'state.json'), JSON.stringify({ stamp: start, revision }))
    return { glb, revision, portable: true }
  }
}
