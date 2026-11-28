import { describe, expect, it } from 'vitest'
import {
  buildTripoRequest, defaultTripoConfig, describeTripo, reconcileTripoSettings, TRIPO_OPERATIONS, validateTripoConfig,
  type TripoConfig, type TripoInputs,
} from '../src/shared/tripoCatalog'

const task = '550e8400-e29b-41d4-a716-446655440000'
const empty = { prompt: '', images: [] }
const mesh = { ...empty, mesh: task }
const pic = (role = 'image', value = 'file_abc') => ({ role, value })
const config = (operation: string, settings: TripoConfig['settings'] = {}, model?: string): TripoConfig =>
  ({ operation, ...model && { model }, settings })
const req = (id: string, inputs: TripoInputs, settings?: TripoConfig['settings'], model?: string) =>
  buildTripoRequest(config(id, settings, model), inputs)

describe('Tripo request boundary', () => {
  it('builds one text-to-image request even for four variations and omits provider defaults', () => {
    expect(buildTripoRequest({ ...defaultTripoConfig(), count: 4 }, { ...empty, prompt: '  stone altar ' })).toEqual({
      path: '/generation/text-to-image', body: { prompt: 'stone altar', model: 'seedream_v4' },
    })
    expect(() => req('text-to-image', { ...empty, prompt: '   ' })).toThrow(/prompt/i)
    expect(() => req('text-to-image', { prompt: 'stone', images: [pic()] })).toThrow(/image/i)
  })

  it.each([0, 5, 1.5, NaN])('rejects unsafe batch quantity %s', count => {
    expect(() => validateTripoConfig({ ...defaultTripoConfig(), count })).toThrow(/count|quantity/i)
    expect(() => validateTripoConfig({ ...config('text-to-model'), count: 2 })).toThrow(/count|quantity/i)
  })

  it('permits only known operations, models, keys and finite values, even in a loaded board', () => {
    for (const bad of [
      config('../transfer'), config('retopology', {}, 'banana'), config('text-to-image', {}, 'chat_image_1'),
      config('rig-check', { callback_url: 'https://example.invalid' }), config('image-to-splat', { model_seed: Infinity }),
      { ...config('texture'), url: 'https://example.invalid' }, { ...config('texture'), settings: [] },
      { ...config('texture'), settings: JSON.parse('{"__proto__":{"a":1}}') },
    ]) expect(() => validateTripoConfig(bad)).toThrow()
  })

  it('has a closed list of routes and a buildable, storable setup for each operation', () => {
    for (const { id, path } of TRIPO_OPERATIONS) {
      const c = defaultTripoConfig(id)
      expect(validateTripoConfig(c)).toEqual(c)
      expect(describeTripo(c).path).toBe(path)
      if(id.startsWith('studio-')) expect(path).toBe('tripo_'+id.slice(7).replaceAll('-','_'))
      else expect(path).toMatch(/^\/(generation|models|mesh|animations)\/[a-z-]+$/)
    }
    expect(() => req('import-model', { ...empty, mesh: 'https://example.invalid/model.glb' })).toThrow()
    expect(() => req('image-to-splat', { ...empty, images: [pic('image', '../secrets')] })).toThrow()
    expect(() => req('rig', { ...mesh, prompt: 'unexpected' })).toThrow(/prompt/i)
  })
  it('separates Studio modeling controls and upload keys from the API catalog', () => {
    expect(req('studio-text-to-model', { ...empty, prompt:'stone' })).toEqual({
      path:'tripo_text_to_model', body:{ family:'hd', model_version:'v3.1-20260211', texture:false, prompt_text:'stone' },
    })
    expect(req('studio-image-to-model', { ...empty, images:[pic('image','uploads/ref-1')] }, {texture:true}, 'Nexus-v2.0-20260801')).toEqual({
      path:'tripo_image_to_model', body:{ family:'smart_mesh', model_version:'Nexus-v2.0-20260801', texture:true, image_key:'uploads/ref-1' },
    })
    expect(() => req('image-to-model', { ...empty, images:[pic('image','uploads/ref-1')] })).toThrow()
    expect(() => req('studio-text-to-model', { ...empty, prompt:'a'.repeat(2001) })).toThrow(/2000/)
    expect(() => req('studio-text-to-model', { ...empty, prompt:'stone' }, {pbr:true})).toThrow()
  })
})

describe('images and turnaround', () => {
  it('uses one input or ordered inputs for fusion, independently of output count', () => {
    const c = { ...config('image-to-image', { template: 't_pose' }), count: 3 }
    expect(buildTripoRequest(c, { ...empty, images: [pic()] }).body).toEqual({
      model: 'seedream_v5', input: 'file_abc', template: 't_pose',
    })
    expect(buildTripoRequest(c, { ...empty, images: [pic('image', task), pic()] }).body).toEqual({
      model: 'seedream_v5', inputs: [task, 'file_abc'], template: 't_pose',
    })
    expect(() => req('image-to-image', { ...empty, images: [pic()] })).toThrow(/prompt/i)
    expect(() => req('image-to-image', { prompt: 'edit', images: Array.from({ length: 5 }, () => pic()) })).toThrow(/4/)
    expect(describeTripo(config('image-to-image', {}, 'banana2')).slots.find(x => x.role === 'image')?.max).toBe(10)
    expect(describeTripo(config('image-to-image', {}, 'chat_image_2')).slots.find(x => x.role === 'image')?.max).toBe(16)
  })

  it('enforces model-specific size, ratio, alpha, watermark and quality controls', () => {
    expect(() => validateTripoConfig(config('image-to-image', {}, 'seedream_v4'))).toThrow()
    expect(() => validateTripoConfig(config('text-to-image', { quality: 'high' }, 'banana_pro'))).toThrow()
    expect(() => validateTripoConfig(config('text-to-image', { size: '4K' }, 'seedream_v5'))).toThrow()
    expect(() => validateTripoConfig(config('text-to-image', { size: '2K' }, 'banana'))).toThrow()
    expect(() => validateTripoConfig(config('image-to-image', { watermark: true }))).toThrow()
    expect(() => validateTripoConfig(config('text-to-image', { aspect_ratio: '1:8' }, 'banana_pro'))).toThrow()
    expect(validateTripoConfig(config('text-to-image', { size: '0.5K', aspect_ratio: '1:8' }, 'banana2')).settings.size).toBe('0.5K')
    expect(() => validateTripoConfig(config('text-to-image', { background: 'transparent', output_format: 'jpeg' }, 'chat_image_2.5_flare'))).toThrow()
    expect(() => validateTripoConfig(config('text-to-image', { quality: 'max' }, 'chat_image_2'))).toThrow()
    expect(req('text-to-image', { ...empty, prompt: 'glass' }, { quality: 'max', background: 'transparent' }, 'chat_image_2.5_flare').body.quality).toBe('max')
  })

  it('passes the selected wire format for every offered image model and never substitutes an unsupported encoding', () => {
    const common = ['seedream_v5', 'banana', 'banana_pro', 'banana2', 'chat_image_1.5', 'chat_image_2', 'chat_image_2.5_flare', 'chat_image_2.5_sunburst']
    for (const op of ['text-to-image', 'image-to-image']) {
      const inputs = { prompt: 'stone', images: op === 'image-to-image' ? [pic()] : [] }
      for (const model of op === 'text-to-image' ? ['seedream_v4', ...common] : common) {
        expect(req(op, inputs, { output_format: 'jpeg' }, model).body.output_format).toBe('jpeg')
        expect(req(op, inputs, { output_format: 'png' }, model).body.output_format).toBe('png')
        expect(() => req(op, inputs, { output_format: 'webp' }, model)).toThrow()
      }
    }
  })

  it('checks both edges, pixels, aspect ratio and alignment for custom chat image sizes', () => {
    const pixels = (width: number, height: number) => req('text-to-image', { ...empty, prompt: 'panorama' },
      { size_mode: 'pixels', width, height }, 'chat_image_2')
    expect(pixels(1536, 864).body).toEqual({ model: 'chat_image_2', size: '1536x864', prompt: 'panorama' })
    for (const [w, h] of [[1080, 1920], [4000, 1600], [3008, 512], [256, 256], [3840, 3840]]) {
      expect(() => pixels(w, h)).toThrow(/pixel|size|dimension/i)
    }
  })

  it('does not round out-of-range custom Seedream sizes into an accepted size', () => {
    const pixels = (width: number, height: number, model: string) => req('text-to-image', { ...empty, prompt: 'altar' },
      { size_mode: 'pixels', width, height }, model)
    expect(pixels(2560, 1440, 'seedream_v4').body.size).toBe('2560x1440')
    expect(pixels(4096, 4096, 'seedream_v4').body.size).toBe('4096x4096')
    expect(() => pixels(2576, 1431, 'seedream_v4')).toThrow(/size|pixel/i)
    expect(() => pixels(4097, 4096, 'seedream_v4')).toThrow(/size|pixel/i)
    expect(() => pixels(4001, 2600, 'seedream_v5')).toThrow(/size|pixel/i)
  })

  it('requires a multiview task for edits and serializes only named, nonempty edit prompts', () => {
    const input = { ...empty, images: [pic('views', task)] }
    expect(req('edit-multiview', input, { front_prompt: '  change boots ', right_prompt: 'fix cuff' })).toEqual({
      path: '/generation/edit-multiview', body: { input: task, prompts: [{ view: 'front', prompt: 'change boots' }, { view: 'right', prompt: 'fix cuff' }] },
    })
    expect(() => req('edit-multiview', input)).toThrow(/view.*prompt|instruction/i)
    expect(() => req('edit-multiview', { ...empty, images: [pic('views')] }, { left_prompt: 'fix sleeve' })).toThrow(/task/i)
    expect(() => req('edit-multiview', input, { front_prompt: 'z'.repeat(1025) })).toThrow(/1024/)
    expect(req('image-to-multiview', { ...empty, images: [pic()] }).body).toEqual({ input: 'file_abc' })
    expect(() => req('image-to-multiview', { ...empty, images: [pic('image', task)] })).toThrow(/file/i)
  })
})

describe('H and P mesh generation', () => {
  it('supports named view keys, requires front and one other, or a single returned turnaround task', () => {
    const views = (images: TripoInputs['images']) => req('multiview-to-model', { ...empty, images })
    expect(views([pic('right', 'file_side'), pic('front')]).body.inputs).toEqual([{ front: 'file_abc' }, { right: 'file_side' }])
    for (const invalid of [[pic('left'), pic('right')], [pic('front')], [pic('front'), pic('front')], [pic('front'), pic('upper')]]) {
      expect(() => views(invalid)).toThrow()
    }
    expect(req('multiview-to-model', { ...empty, images: [pic('views', task)] }, { view_source: 'turnaround' }).body.inputs).toEqual([{ task_id: task }])
    expect(() => req('multiview-to-model', { ...empty, images: [pic('front'), pic('views', task)] }, { view_source: 'turnaround' })).toThrow()
    expect(req('image-to-model', { ...empty, images: [pic('image', task)] }).body.input).toBe(task)
  })

  it('rejects geometry controls unavailable on v2.5 or P1 and maps P2 topology-dependent limits', () => {
    const gen = (model: string, settings: TripoConfig['settings']) => req('text-to-model', { ...empty, prompt: 'stone altar' }, settings, model)
    for (const key of ['quad', 'smart_low_poly', 'generate_parts', 'auto_size', 'geometry_quality', 'compress']) {
      expect(() => gen('v2.5-20250123', { [key]: true })).toThrow()
    }
    expect(() => gen('P1-20260311', { quad: true })).toThrow()
    expect(() => gen('P1-20260311', { face_limit: 49 })).toThrow()
    expect(() => gen('P2-20260801', { quad: true, face_limit: 25001 })).toThrow()
    expect(gen('P2-20260801', { face_limit: 50000 }).body.face_limit).toBe(50000)
    expect(gen('P2-20260801', { face_limit: 48, quad: true }).body.quad).toBe(true)
    expect(() => gen('v3.0-20250812', { face_limit: 1000001 })).toThrow()
    expect(gen('v3.0-20250812', { face_limit: 2000000, geometry_quality: 'detailed' }).body.face_limit).toBe(2000000)
    expect(() => gen('v3.1-20260211', { smart_low_poly: true, quad: true, face_limit: 10001 })).toThrow()
  })

  it('makes texture, PBR and mutually exclusive parts modes explicit on the wire', () => {
    const inputs = { ...empty, prompt: 'stone altar' }
    expect(req('text-to-model', inputs, { generate_parts: true }).body).toMatchObject({ generate_parts: true, texture: false, pbr: false })
    expect(req('text-to-model', inputs, { texture: false }).body).toMatchObject({ texture: false, pbr: false })
    expect(() => req('text-to-model', inputs, { texture: false, pbr: true })).toThrow()
    expect(() => req('text-to-model', inputs, { generate_parts: true, quad: true })).toThrow()
    expect(() => req('text-to-model', inputs, { texture_version: 'v2.5-20250123', texture_quality: 'fast' })).toThrow()
    expect(() => req('text-to-model', { ...empty, prompt: 'x'.repeat(1025) })).toThrow(/1024/)
    expect(() => req('text-to-model', inputs, { negative_prompt: 'x'.repeat(256) })).toThrow(/255/)
    expect(() => req('text-to-model', inputs, { enable_image_autofix: true })).toThrow()
  })

  it('lets Details discard settings invalidated by a model change without weakening native validation', () => {
    const switched = config('text-to-model', { quad: true, pbr: true, face_limit: 25000 }, 'P1-20260311')
    expect(() => validateTripoConfig(switched)).toThrow()
    expect(reconcileTripoSettings(switched).settings).toEqual({ pbr: true })
  })
})
