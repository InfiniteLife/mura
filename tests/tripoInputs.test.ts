import { randomUUID } from 'node:crypto'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { crc32, deflateSync } from 'node:zlib'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { MeshSources } from '../src/main/mesh/sources'
import { createProject } from '../src/main/projectStore'
import { AssetCache } from '../src/main/assetCache'
import { DesktopOriginals } from '../src/main/projectOriginals'
import { originOf, prepareTripo } from '../src/main/tripo/inputs'
import { tripoHash, TripoRuns } from '../src/main/tripo/runs'
import type { ImageFile, SceneElement } from '../src/shared/project'
import type { TripoBinding, TripoMarker } from '../src/shared/tripo'
import { defaultTripoConfig, describeTripo, type TripoConfig } from '../src/shared/tripoCatalog'

const clean: (() => Promise<void>)[] = []
afterEach(async () => {
  for (const cleanup of clean.splice(0).reverse()) await cleanup()
})
const geom = { x: 0, y: 0, width: 100, height: 100, angle: 0 }
const nodeId = 'generator'
const bind = (role: string, elementId: string) => ({ role, elementId })
function step(config: TripoConfig, inputs: TripoBinding[], prompt = ''): SceneElement {
  return { ...geom, id: nodeId, type: 'rectangle', customData: { muraTripoNode: { version: 1, config, prompt, inputs } } }
}

// Real, tiny RGB PNGs. Separate colors give each saved original independent bytes and identity.
function png(color: number, width = 16, height = 16): Buffer {
  function chunk(name: string, bytes: Buffer) {
    const data = Buffer.concat([Buffer.from(name), bytes])
    const result = Buffer.alloc(data.length + 8)
    result.writeUInt32BE(bytes.length); data.copy(result, 4); result.writeUInt32BE(crc32(data), data.length + 4)
    return result
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width); header.writeUInt32BE(height, 4); header[8] = 8; header[9] = 2
  const rows = Array.from({ length: height }, () => Buffer.concat([Buffer.from([0]), Buffer.alloc(width * 3, color)]))
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', header), chunk('IDAT', deflateSync(Buffer.concat(rows))), chunk('IEND', Buffer.alloc(0))])
}
function glb(): Buffer {
  const json = JSON.stringify({ asset: { version: '2.0' }, scenes: [{ nodes: [] }], scene: 0 })
  const chunk = Buffer.from(json.padEnd(Math.ceil(json.length / 4) * 4))
  const bytes = Buffer.alloc(20 + chunk.length)
  bytes.write('glTF'); bytes.writeUInt32LE(2, 4); bytes.writeUInt32LE(bytes.length, 8)
  bytes.writeUInt32LE(chunk.length, 12); bytes.write('JSON', 16); chunk.copy(bytes, 20)
  return bytes
}
function image(id: string, extra: Record<string, unknown> = {}): SceneElement {
  return { ...geom, type: 'image', id, fileId: id, customData: extra }
}
const file = (id: string, bytes: Buffer): ImageFile => ({ id, mimeType: 'image/png', created: 0, dataURL: 'data:image/png;base64,' + bytes.toString('base64') })

async function fixture(desktop = false) {
  const dir = await mkdtemp(join(tmpdir(), 'mura-tripo-inputs-'))
  clean.push(() => rm(dir, { recursive: true, force: true }))
  const profile = join(dir, 'profile')
  const session = await createProject(join(dir, 'project'), profile, { elements: [], appState: {}, files: {} }, undefined,
    desktop ? new DesktopOriginals(new AssetCache()) : undefined)
  const runs = new TripoRuns(profile, () => {})
  clean.push(() => runs.shutdown())
  const save = async (elements: SceneElement[], files: ImageFile[]) => session.save({ elements, appState: {}, files: Object.fromEntries(files.map(f => [f.id, f])) })
  const prepare = () => prepareTripo(session, profile, nodeId, runs)
  const makeMesh = async () => {
    const source = join(dir, 'original.glb'), bytes = glb(), poster = png(180)
    await writeFile(source, bytes)
    const entry = await new MeshSources(session.root, session.project.id, profile).add(source, 'link', tripoHash(bytes), true)
    return { bytes, source, poster: file('poster', poster), card: { sourceId: entry.id, posterRevision: entry.hash, shading: 'material' } }
  }
  // Use real persisted task/output provenance; only the remote service boundary is simulated.
  const produce = async (operation: string, output: Record<string, unknown>, bytes: Buffer) => {
    const taskId = randomUUID(), config = defaultTripoConfig(operation)
    const run = await runs.start(originOf(session), { config, generatorId: 'parent-node', prompt: '', inputs: [] },
      { path: describeTripo(config).path, body: {} }, {
        submit: async () => taskId, task: async () => ({ status: 'success', output }), download: async () => bytes,
      })
    await runs.settle()
    const saved = await runs.get(originOf(session), run.id)
    expect(saved.status).toBe('done')
    const first = saved.outputs[0]
    const marker: TripoMarker = { generatorId: 'parent-node', runId: run.id, outputId: first.id, taskId: first.taskId,
      taskType: first.taskType, kind: first.kind, role: first.role }
    return marker
  }
  return { save, prepare, makeMesh, produce, session }
}

describe('saved Tripo inputs', () => {
  it('passes the Studio model ID from a saved board result, not the creation task ID or an upload', async () => {
    const f = await fixture(), { bytes, poster, card } = await f.makeMesh(), assetId = randomUUID()
    const marker = await f.produce('studio-image-to-model', { studioAssets: [
      { kind: 'model', label: 'model', assetId, url: 'https://cdn.tripo3d.ai/mesh.glb' },
    ] }, bytes)
    await f.save([image('poster', { muraMesh: card, muraTripoOutput: marker }),
      step(defaultTripoConfig('studio-uv-unwrap'), [bind('mesh', 'poster')])], [poster])
    const prepared = await f.prepare(), upload = vi.fn()
    expect(prepared.uploads).toBe(0)
    expect(await prepared.upload(upload)).toEqual({path: 'tripo_uv_unwrap', body: {source_model_id: assetId}})
    expect(upload).not.toHaveBeenCalled()
  })

  it.each(['studio-retarget-model','studio-text-to-motion'])('keeps standalone %s GLBs as files, not reusable geometry', async operation => {
    const f = await fixture()
    const marker = await f.produce(operation, { studioAssets: [
      {kind:'motion',label:'motion',assetId:randomUUID(),url:'https://cdn.tripo3d.ai/walk.glb'},
    ] }, glb())
    expect(marker.kind).toBe('file')
    await f.save([{...geom, id:'clip', type:'text', text:'Save original', customData:{muraTripoOutput:marker}},
      step(defaultTripoConfig('studio-uv-unwrap'),[bind('mesh','clip')])],[])
    await expect(f.prepare()).rejects.toThrow(/compatible mesh/)
  })

  it('reads the heading and unwrapped body of a saved margin callout as one input', async () => {
    const f = await fixture(), groupIds = ['callout']
    await f.save([
      { ...geom, groupIds, type: 'rectangle', id: 'body', customData: { muraNote: 'margin-callout' } },
      { ...geom, groupIds, type: 'rectangle', id: 'head', customData: { muraNotePart: 'heading' } },
      { ...geom, groupIds, type: 'text', id: 'title', containerId: 'head', text: 'Cavern lighting' },
      { ...geom, groupIds, type: 'text', id: 'copy', containerId: 'body', text: 'Warm\nrim light', originalText: 'Warm rim light' },
      step(defaultTripoConfig('text-to-model'), [bind('prompt', 'body')]),
    ], [])
    const { setup, uploads } = await f.prepare()
    expect(setup.prompt).toBe('Cavern lighting\nWarm rim light')
    expect(uploads).toBe(0)
  })
  it.each(['text-to-image', 'image-to-image'])('prepares an edit from saved %s settings, native wires and original pixels', async operation => {
    const f = await fixture(true), bytes = png(74)
    const config = { ...defaultTripoConfig(operation), model: 'banana2', settings: { aspect_ratio: '3:4' } }
    const stackTarget = { coverId: 'original', collectionId: 'stack-original' }
    const generator: SceneElement = { ...geom, id: nodeId, type: 'rectangle', customData: {
      muraGenerator: { version: 1, provider: 'tripo', prompt: 'Local prompt', tripo: { ...config, count: 3 } },
      muraEditStack: stackTarget,
    } }
    const wire = (source: string): SceneElement => ({ ...geom, id: 'wire-' + source, type: 'arrow', points: [[0, 0], [100, 100]], customData: { muraLink: 'generation' },
      startBinding: { elementId: source, focus: 0, gap: 8 }, endBinding: { elementId: nodeId, focus: 0, gap: 8 } })
    await f.save([generator, image('original', { muraStack: { collectionId: stackTarget.collectionId, versions: [] } }),
      { ...geom, id: 'text', type: 'text', text: 'Connected prompt' }, wire('text'), wire('original')], [file('original', bytes)])
    const prepared = await f.prepare(), upload = vi.fn(async () => 'file_original')
    expect(prepared.setup.prompt).toBe('Local prompt\n\nConnected prompt')
    expect(prepared.setup.config.count).toBe(3)
    expect(prepared.setup.stackTarget).toEqual(stackTarget)
    expect(await prepared.upload(upload)).toMatchObject({ path: '/generation/image-to-image',
      body: { model: 'banana2', aspect_ratio: '3:4', input: 'file_original', prompt: 'Local prompt\n\nConnected prompt' } })
    expect(upload).toHaveBeenCalledExactlyOnceWith(bytes, 'reference.png', 'image/png')
  })
  it('resolves just the selected native original from a heavy board without loading unrelated images', async () => {
    const f = await fixture(true), images = Array.from({ length:16 }, (_, i) => file('item-' + i, png(i)))
    await f.save([...images.map(f => image(f.id)), step(defaultTripoConfig('image-to-model'), [bind('image', 'item-2')])], images)
    expect(f.session.document().snapshot.files['item-2'].dataURL).toMatch(/^mura-asset:\/\//)
    await rm(join(f.session.root, 'assets', tripoHash(png(1)) + '.png'))
    const prepared = await f.prepare(), send = vi.fn(async () => 'file_selected')
    await prepared.upload(send)
    expect(send).toHaveBeenCalledExactlyOnceWith(png(2), 'reference.png', 'image/png')
    await writeFile(join(f.session.root, 'assets', tripoHash(png(2)) + '.png'), png(3))
    await expect(f.prepare()).rejects.toThrow(/integrity/i)
  })
  it('uploads a linked GLB original rather than its display poster, then refuses a changed file', async () => {
    const f = await fixture(), { bytes, poster, source, card } = await f.makeMesh()
    await f.save([image('poster', { muraMesh: card }), step(defaultTripoConfig('import-model'), [bind('mesh', 'poster')])], [poster])
    const prepared = await f.prepare(), upload = vi.fn(async () => 'file_full_mesh')
    expect(prepared.uploads).toBe(1)
    expect(await prepared.upload(upload)).toEqual({ path: '/models/import', body: { input: 'file_full_mesh' } })
    expect(upload).toHaveBeenCalledWith(bytes, 'model.glb', 'model/gltf-binary')
    await writeFile(source, Buffer.concat([bytes, Buffer.alloc(4)]))
    await expect(f.prepare()).rejects.toThrow(/changed|refresh/i)
  })

  it('keeps named view roles independent of board order and uploads only their original PNGs', async () => {
    const f = await fixture(), front = png(3), right = png(7)
    const c = defaultTripoConfig('multiview-to-model')
    await f.save([image('first'), image('second'), step(c, [bind('right', 'first'), bind('front', 'second')])],
      [file('first', right), file('second', front)])
    const prepared = await f.prepare()
    expect(prepared.setup.inputs.map(i => [i.role, i.hash])).toEqual([['right', tripoHash(right)], ['front', tripoHash(front)]])
    const sent = await prepared.upload(async bytes => bytes.equals(front) ? 'file_front' : bytes.equals(right) ? 'file_right' : 'file_wrong')
    expect(sent.body.inputs).toEqual([{ front: 'file_front' }, { right: 'file_right' }])
  })

  it('chains a verified segmentation task directly into completion but cannot use a forged or wrong-type marker', async () => {
    const f = await fixture(), { bytes, poster, card } = await f.makeMesh()
    const segmented = await f.produce('segment', { model_url: 'https://cdn.tripo3d.ai/segment.glb' }, bytes)
    const textured = await f.produce('texture', { model_url: 'https://cdn.tripo3d.ai/texture.glb' }, bytes)
    const save = (marker: TripoMarker) => f.save([image('poster', { muraMesh: card, muraTripoOutput: marker }),
      step(defaultTripoConfig('complete'), [bind('mesh', 'poster')])], [poster])
    await save(segmented)
    const prepared = await f.prepare(), send = vi.fn(async () => 'file_wrong')
    expect(prepared.uploads).toBe(0)
    expect((await prepared.upload(send)).body.input).toBe(segmented.taskId)
    expect(send).not.toHaveBeenCalled()
    for (const invalid of [{ ...segmented, taskId: randomUUID() }, { ...segmented, runId: randomUUID() }, { ...textured, taskType: 'mesh_segmentation' }]) {
      await save(invalid)
      await expect(f.prepare()).rejects.toThrow(/task/i)
    }
  })

  it('uses own original pixels rather than trusting stale output provenance on a portable board', async () => {
    const f = await fixture(), initial = png(12), replacement = png(33)
    const marker = await f.produce('text-to-image', { generated_image_url: 'https://cdn.tripo3d.ai/seed.png' }, initial)
    const images = [image('result', { muraTripoOutput: marker }), step(defaultTripoConfig('image-to-model'), [bind('image', 'result')])]
    await f.save(images, [file('result', initial)])
    const matched = await f.prepare()
    expect(matched.uploads).toBe(0)
    await f.save(images, [file('result', replacement)])
    const stale = await f.prepare()
    expect(stale.setup.inputs[0].taskId).toBeUndefined()
    const sent = await stale.upload(async bytes => bytes.equals(replacement) ? 'file_replaced' : 'file_wrong')
    expect(sent.body.input).toBe('file_replaced')
  })

  it('rejects invalid inputs before exposing an upload or creating any submission', async () => {
    const f = await fixture()
    const partial = step(defaultTripoConfig('multiview-to-model'), [bind('front', 'front')])
    await f.save([image('front'), partial], [file('front', png(33))])
    const upload = vi.fn(async () => 'file_test'), submit = vi.fn()
    await expect(f.prepare().then(prepared => prepared.upload(upload)).then(submit)).rejects.toThrow(/other|two|2/)
    expect(upload).not.toHaveBeenCalled(); expect(submit).not.toHaveBeenCalled()
  })

  it('preflights edit reference dimensions from original pixels before uploading any reference', async () => {
    const f = await fixture(), valid = file('first', png(25))
    const elements = [image('first'), image('second'), step(defaultTripoConfig('image-to-image'),
      [bind('image', 'first'), bind('image', 'second')], 'keep both materials')]
    const upload = vi.fn(async () => 'file_test')
    for (const bad of [png(99, 13, 16), png(99, 16, 49)]) {
      await f.save(elements, [valid, file('second', bad)])
      await expect(f.prepare().then(prepared => prepared.upload(upload))).rejects.toThrow(/pixel|dimension|aspect|14|ratio/i)
    }
    expect(upload).not.toHaveBeenCalled()
    // A 3:1 original at the 14px minimum passes even though the board item is displayed as a square.
    await f.save(elements, [valid, file('second', png(99, 42, 14))])
    expect((await f.prepare()).uploads).toBe(2)
  })

  it('uses only original turnaround tasks for separate view edits', async () => {
    const f = await fixture(), bytes = png(15)
    const marker = await f.produce('image-to-multiview', { generate_multiview_image: { front_view_url: 'https://cdn.tripo3d.ai/front.png' } }, bytes)
    const c = { ...defaultTripoConfig('edit-multiview'), settings: { front_prompt: 'fix camera angle' } }
    const snapshot = (m: TripoMarker) => f.save([image('view', { muraTripoOutput: m }), step(c, [bind('views', 'view')])], [file('view', bytes)])
    await snapshot(marker)
    const prepared = await f.prepare(), upload = vi.fn(async () => 'file_wrong')
    expect((await prepared.upload(upload)).body).toEqual({ input: marker.taskId, prompts: [{ view: 'front', prompt: 'fix camera angle' }] })
    expect(upload).not.toHaveBeenCalled()
    const notTurnaround = await f.produce('text-to-image', { generated_image_url: 'https://cdn.tripo3d.ai/image.png' }, bytes)
    await snapshot({ ...notTurnaround, taskType: 'image_to_multiview' })
    await expect(f.prepare()).rejects.toThrow(/task/i)
  })

  it('rejects an edit addressed to a missing view of an otherwise valid turnaround', async () => {
    const f = await fixture(), bytes = png(18)
    const marker = await f.produce('image-to-multiview', { generate_multiview_image: { front_view_url: 'https://cdn.tripo3d.ai/front.png' } }, bytes)
    const c = { ...defaultTripoConfig('edit-multiview'), settings: { back_prompt: 'correct coat' } }
    await f.save([image('front', { muraTripoOutput: marker }), step(c, [bind('views', 'front')])], [file('front', bytes)])
    await expect(f.prepare()).rejects.toThrow(/back|missing view|available view/i)
  })

  it('does not accept a Gaussian splat result as a mesh via its board file label', async () => {
    const f = await fixture(), marker = await f.produce('image-to-splat', { model_url: 'https://cdn.tripo3d.ai/scene.splat' }, Buffer.alloc(32))
    const result = { ...geom, id: 'label', type: 'text', text: 'Gaussian splat', customData: { muraTripoOutput: marker } }
    await f.save([result, step(defaultTripoConfig('smartsegment-model'), [bind('mesh', 'label')])], [])
    await expect(f.prepare()).rejects.toThrow(/mesh|GLB|compatible|original/i)
  })
})
