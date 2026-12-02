import { addRetargetClips, describeAnimation, describeExport } from './tripoCatalogAnimation'
import {
  axis, flag, geometryTaskTypes, imageSlot, meshSlot, namedViewInputs, numeric, partsField, promptSlot, select, textField,
  textureAlignment, textureModels, textureQuality, viewSlots, type TripoConfig, type TripoField, type TripoInputs, type TripoStage,
} from './tripoCatalogSchema'

const identity = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
function texture(config: TripoConfig): TripoStage {
  const { model, settings } = config
  const slots = [meshSlot()]
  const fields = [select('guidance', 'Texture guidance', ['none', 'text', 'image', 'views'], 'none', { local: true }),
    flag('pbr', 'PBR material maps', true), numeric('texture_seed', 'Texture seed'), textureAlignment(),
    textureQuality(model !== textureModels[2]), partsField(), select('compress', 'Compression', ['geometry']), flag('bake', 'Bake textures', true)]
  if (model !== textureModels[2]) fields.push(flag('delight', 'Remove baked lighting', model === textureModels[0]))
  if (settings.guidance === 'text') slots.push(promptSlot(true), imageSlot('style', 'Optional style image', 0))
  else if (settings.guidance === 'image') slots.push(imageSlot('image', 'Texture reference', 1))
  else if (settings.guidance === 'views') slots.push(...viewSlots())
  return { fields, slots, note: 'Tripo-generated meshes may reuse existing guidance. Supply text, an image or named views for an uploaded model.' }
}

function segmentation({ operation, model, settings }: TripoConfig): TripoStage {
  if (operation === 'segment') {
    const slots = [meshSlot()]
    const fields: TripoField[] = []
    if (model === 'v2.0-20260430') {
      fields.push(flag('reference_mask', 'Use a reference mask', false, { local: true }))
      if (settings.reference_mask === true) slots.push(imageSlot('mask', 'Reference mask', 1))
      else fields.push(select('segmentation_granularity', 'Granularity', ['simple', 'balanced', 'detailed'], 'balanced'),
        flag('split_by_connectivity', 'Split connected components', true))
    }
    return { slots, fields }
  }
  if (operation === 'complete') return {
    slots: [meshSlot('task', 'Segmented Tripo mesh', ['mesh_segmentation'])],
    fields: [select('completion_mode', 'Completion mode', ['ai_completion', 'quick_cap'], 'ai_completion'), partsField()],
    note: 'Requires a previous segmentation task, not an arbitrary mesh upload.',
  }
  const fromModel = operation === 'smartsegment-model'
  const fields = [select('granularity', 'Granularity', ['coarse', 'medium', 'fine'], 'medium'), textField('hint', 'Segmentation hint', 10000)]
  if (fromModel) {
    fields.push(select('transform_mode', 'Model transform', ['identity', 'custom'], 'identity', { local: true }))
    if (settings.transform_mode === 'custom') fields.push(...identity.map((initial, i) =>
      numeric('transform_' + i, 'Column ' + (Math.floor(i / 4) + 1) + ', row ' + (i % 4 + 1), { kind: 'number', default: initial, local: true })))
  }
  const glbTaskTypes = [...geometryTaskTypes, 'texture_model', 'mesh_segmentation', 'mesh_completion', 'highpoly_to_lowpoly',
    'mesh_uv', 'convert_model', 'animate_rig', 'animate_retarget']
  return { slots: fromModel ? [meshSlot('file-or-task', 'GLB mesh', glbTaskTypes)] : [imageSlot('image', 'Source image', 1, 1, 'file-or-task',
    ['text_to_image', 'image_to_image', 'text_to_model'])], fields,
  note: fromModel ? 'Smart segmentation requires GLB. Use the identity transform for the original model coordinates.'
    : 'This pipeline includes automatic modeling. It is different from segmenting an existing mesh.' }
}

function retopology({ model, settings }: TripoConfig): TripoStage {
  const basic = model === 'v1.0'
  const quad = settings.quad === true
  const fields = [flag('quad', 'Quad mesh', false),
    numeric('face_limit', 'Face limit', { required: basic, min: basic ? 1 : 500, max: basic ? (quad ? 150000 : 2000000) : (quad ? 10000 : 20000) })]
  if (!basic) fields.push(flag('bake', 'Bake textures', true), partsField())
  if (model === 'v3.0') fields.push(flag('smart_uv', 'Unwrap UVs in this task', false))
  return { fields, slots: [meshSlot()], ...(quad && model === 'v2.0' && { output: 'file' }),
    note: 'For a separate UV atlas preview, run Smart UV on the result.' }
}

export function describeProcessing(config: TripoConfig): TripoStage {
  switch (config.operation) {
    case 'import-model': return { slots: [meshSlot('file', 'Project mesh to upload')], fields: [] }
    case 'texture': return texture(config)
    case 'segment': case 'complete': case 'smartsegment-model': case 'smartsegment-image': return segmentation(config)
    case 'retopology': return retopology(config)
    case 'smart-uv': return { slots: [meshSlot()], fields: [flag('bake', 'Bake textures', true), select('export_orientation', 'Forward axis', axis),
      select('compress', 'Compression', ['geometry'])], note: 'Input must have at most 80,000 equivalent triangles (one quad counts as two).' }
    case 'rig-check': case 'rig': case 'retarget': return describeAnimation(config)
    case 'export': return describeExport(config)
    default: throw new Error('Unsupported Tripo processing operation.')
  }
}

export function applyProcessingInputs(config: TripoConfig, inputs: TripoInputs, body: Record<string, unknown>): void {
  const { operation, settings } = config
  const { images, mesh, prompt } = inputs
  body.input = operation === 'smartsegment-image' ? images[0].value : mesh
  if (typeof settings.part_names === 'string') {
    const parts = settings.part_names.split(/[,\r\n]+/).map(name => name.trim()).filter(Boolean)
    if (parts.length) body.part_names = [...new Set(parts)]
  }
  switch (operation) {
    case 'texture':
      if (settings.guidance === 'text') body.texture_prompt = { text: prompt, ...(images.length && { style_image: { file_token: images[0].value } }) }
      else if (settings.guidance === 'image') body.texture_prompt = { image: { file_token: images[0].value } }
      else if (settings.guidance === 'views') body.texture_prompt = { images: namedViewInputs(images) }
      else if (mesh?.startsWith('file_')) throw new Error('Choose texture guidance for the uploaded mesh.')
      break
    case 'segment': if (images.length) body.ref_image = images[0].value; break
    case 'smartsegment-image': body.seg_type = 'image'; break
    case 'smartsegment-model':
      body.seg_type = 'model'
      body.transform = identity.map((initial, i) => settings['transform_' + i] ?? initial)
      break
    case 'retarget': addRetargetClips(config, body); break
  }
}
