import { describe, expect, it } from 'vitest'
import { buildTripoRequest, describeTripo, type TripoConfig, type TripoInputs } from '../src/shared/tripoCatalog'

const task = '550e8400-e29b-41d4-a716-446655440000'
const mesh = { prompt: '', images: [], mesh: task }
const image = (role: string) => ({ role, value: 'file_' + role })
const req = (operation: string, settings: TripoConfig['settings'] = {}, inputs: TripoInputs = mesh, model?: string) =>
  buildTripoRequest({ operation, settings, model }, inputs)

describe('model processing', () => {
  it('distinguishes reusable geometry and import tasks from unsupported artifacts before deciding whether to upload', () => {
    for (const operation of ['texture', 'segment', 'retopology', 'smart-uv', 'rig-check', 'rig', 'export']) {
      const slot = describeTripo({ operation, settings: {} }).slots.find(s => s.kind === 'mesh')
      expect(slot?.source).toBe('file-or-task')
      expect(slot?.taskTypes).toEqual(['text_to_model', 'image_to_model', 'multiview_to_model', 'import_model'])
    }
    const smart = describeTripo({ operation: 'smartsegment-model', settings: {} }).slots[0]
    expect(smart.taskTypes).toContain('texture_model')
    expect(smart.taskTypes).not.toContain('image_to_splat')
  })

  it('distinguishes upload-only model import and splat creation from downstream model tasks', () => {
    expect(req('import-model', {}, { ...mesh, mesh: 'file_glb' })).toEqual({ path: '/models/import', body: { input: 'file_glb' } })
    expect(() => req('import-model')).toThrow(/file/i)
    const inputs = { prompt: '', images: [image('image')] }
    expect(req('image-to-splat', { model_seed: 0 }, inputs)).toEqual({
      path: '/generation/image-to-splat', body: { input: 'file_image', model_seed: 0 },
    })
    expect(describeTripo({ operation: 'image-to-splat', settings: {} }).output).toBe('file')
  })

  it('maps mutually exclusive text with optional style, image, and named-view texture guides', () => {
    expect(req('texture', { guidance: 'text' }, { ...mesh, prompt: 'worn leather', images: [image('style')] }).body.texture_prompt).toEqual({
      text: 'worn leather', style_image: { file_token: 'file_style' },
    })
    expect(req('texture', { guidance: 'image' }, { ...mesh, images: [image('image')] }).body.texture_prompt).toEqual({
      image: { file_token: 'file_image' },
    })
    expect(req('texture', { guidance: 'views' }, { ...mesh, images: [image('back'), image('front')] }).body.texture_prompt).toEqual({
      images: [{ front: 'file_front' }, { back: 'file_back' }],
    })
    expect(() => req('texture', { guidance: 'image' }, { ...mesh, prompt: 'unwanted', images: [image('image')] })).toThrow()
    expect(() => req('texture', { guidance: 'text' }, { ...mesh, images: [image('style')] })).toThrow(/prompt/i)
    expect(() => req('texture', { texture_quality: 'fast' }, mesh, 'v2.5-20250123')).toThrow()
    expect(() => req('texture', {}, { ...mesh, mesh: 'file_imported' })).toThrow(/guidance/i)
  })

  it('offers semantic segmentation settings only on v2 and never mixes a reference mask with ignored settings', () => {
    const model = 'v2.0-20260430'
    expect(req('segment', { segmentation_granularity: 'detailed', split_by_connectivity: false }, mesh, model).body).toEqual({
      input: task, model, segmentation_granularity: 'detailed', split_by_connectivity: false,
    })
    expect(() => req('segment', { segmentation_granularity: 'detailed' })).toThrow()
    expect(req('segment', { reference_mask: true }, { ...mesh, images: [image('mask')] }, model).body).toEqual({
      input: task, model, ref_image: 'file_mask',
    })
    expect(() => req('segment', { reference_mask: true, split_by_connectivity: false }, { ...mesh, images: [image('mask')] }, model)).toThrow()
  })

  it('provides the required identity transform on smart segmentation of an untransformed GLB, never on image input', () => {
    expect(req('smartsegment-model', { granularity: 'fine', hint: 'separate panels' })).toEqual({ path: '/mesh/smartsegment', body: {
      input: task, granularity: 'fine', hint: 'separate panels', seg_type: 'model', transform: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
    } })
    expect(req('smartsegment-image', {}, { prompt: '', images: [image('image')] }).body).toEqual({ input: 'file_image', seg_type: 'image' })
    expect(req('smartsegment-model', { transform_mode: 'custom', transform_12: -0.25 }).body.transform).toEqual([
      1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -0.25, 0, 0, 1,
    ])
  })

  it('requires a segmentation task for completion and structures artist-defined part names without JSON', () => {
    expect(req('complete', { completion_mode: 'quick_cap', part_names: 'tripo_part_0,  tripo_part_2' }).body).toEqual({
      input: task, model: 'v1.0-20250506', completion_mode: 'quick_cap', part_names: ['tripo_part_0', 'tripo_part_2'],
    })
    expect(() => req('complete', {}, { ...mesh, mesh: 'file_plain' })).toThrow(/task/i)
    expect(describeTripo({ operation: 'complete', settings: {} }).slots[0].taskTypes).toContain('mesh_segmentation')
  })

  it('separates v3 retopology/UV, v2 retopology and v1 decimation limits', () => {
    expect(req('retopology', { face_limit: 500, smart_uv: true, quad: true }, mesh, 'v3.0').body.smart_uv).toBe(true)
    expect(() => req('retopology', { quad: true, face_limit: 10001 }, mesh, 'v3.0')).toThrow()
    expect(() => req('retopology', { smart_uv: true }, mesh, 'v2.0')).toThrow()
    expect(() => req('retopology', {}, mesh, 'v1.0')).toThrow(/face limit/i)
    expect(() => req('retopology', { bake: false, face_limit: 15000 }, mesh, 'v1.0')).toThrow()
    expect(req('retopology', { face_limit: 2000000 }, mesh, 'v1.0').body.face_limit).toBe(2000000)
    expect(req('smart-uv', { bake: false, export_orientation: '+y' }).body).toMatchObject({ input: task, bake: false, export_orientation: '+y' })
    expect(describeTripo({ operation: 'smart-uv', settings: {} }).note).toContain('80,000')
  })
})

describe('animation and export', () => {
  it('keeps rig-check independent without creating a mesh, and selects skeleton conventions by model and rig type', () => {
    expect(req('rig-check')).toEqual({ path: '/animations/rig-check', body: { input: task } })
    expect(describeTripo({ operation: 'rig-check', settings: {} }).output).toBe('report')
    expect(() => req('rig', { rig_type: 'hexapod' }, mesh, 'v1.0-20240301')).toThrow()
    expect(req('rig', { rig_type: 'biped', spec: 'actorcore' }, mesh, 'v1.0-20240301').body.spec).toBe('actorcore')
    expect(() => req('rig', { spec: 'vrm' }, mesh, 'v1.0-20240301')).toThrow()
    expect(() => req('rig', { rig_type: 'hexapod', spec: 'unity' }, mesh, 'v3.0-20260909')).toThrow()
    expect(req('rig', { rig_type: 'biped', spec: 'unreal', out_format: 'fbx' }, mesh, 'v3.0-20260909').body.spec).toBe('unreal')
  })

  it('chooses one vs up to five documented animations from a compatible preset family', () => {
    expect(req('retarget', { preset_family: 'biped-v3', animation: 'preset:walk' }).body).toEqual({ input: task, animation: 'preset:walk' })
    expect(req('retarget', { preset_family: 'biped-v3', animation: 'preset:dive', animation_2: 'preset:run' }).body).toEqual({
      input: task, animations: ['preset:dive', 'preset:run'],
    })
    expect(() => req('retarget', { preset_family: 'quadruped', animation: 'preset:walk' })).toThrow()
    expect(() => req('retarget', { animation_6: 'preset:biped:idle' })).toThrow()
    expect(() => req('retarget', {}, { ...mesh, mesh: 'file_model' })).toThrow(/task/i)
  })

  it('restricts export options by actual format and omits irrelevant FBX/animation settings', () => {
    expect(req('export', { format: 'FBX', quad: true, force_symmetry: true, texture_packaging: 'zip', fbx_preset: 'bake_scale' }).body).toEqual({
      input: task, format: 'FBX', quad: true, force_symmetry: true, texture_packaging: 'zip', fbx_preset: 'bake_scale',
    })
    expect(req('export', { format: 'OBJ', export_vertex_colors: true }).body).toEqual({ input: task, format: 'OBJ', export_vertex_colors: true })
    const invalid: TripoConfig['settings'][] = [{ format: 'OBJ', texture_packaging: 'zip' }, { format: 'GLTF', quad: true },
      { format: 'FBX', export_vertex_colors: true }, { format: 'STL', animate_in_place: true },
      { format: 'FBX', force_symmetry: true }, { format: 'glb' }]
    for (const controls of invalid) expect(() => req('export', controls)).toThrow()
  })
})
