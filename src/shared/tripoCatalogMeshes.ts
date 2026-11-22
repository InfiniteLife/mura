import {
  axis, flag, imageSlot, namedViewInputs, numeric, promptSlot, select, textField, textImageTaskTypes,
  textureAlignment, textureModels, textureQuality, viewSlots, type TripoConfig, type TripoField,
  type TripoInputs, type TripoSlot, type TripoStage,
} from './tripoCatalogSchema'

export function describeMeshGeneration({ operation, model, settings }: TripoConfig): TripoStage {
  const pSeries = model?.startsWith('P')
  const modernH = !pSeries && model !== 'v2.5-20250123'
  const p2 = model === 'P2-20260801'
  const parts = modernH && settings.generate_parts === true
  const quad = !parts && settings.quad === true
  const smartLow = !parts && modernH && settings.smart_low_poly === true
  const textured = !parts && settings.texture !== false
  const fields: TripoField[] = []
  let slots: TripoSlot[]
  const notes: string[] = []
  if (operation === 'text-to-model') {
    slots = [promptSlot(true)]
    fields.push(textField('negative_prompt', 'Negative prompt', 255), numeric('image_seed', 'Reference image seed'))
  } else if (operation === 'multiview-to-model') {
    fields.push(select('view_source', 'View input', ['named', 'turnaround'], 'named', { local: true }))
    slots = settings.view_source === 'turnaround'
      ? [imageSlot('views', 'Tripo turnaround', 1, 1, 'task', ['image_to_multiview', 'edit_multiview'])] : viewSlots()
    notes.push(settings.view_source === 'turnaround' ? 'Connect one result from a successful turnaround or view edit.'
      : 'Connect a front view plus at least one left, back or right view. Assign each named slot explicitly.')
  } else {
    slots = [imageSlot('image', 'Reference image', 1, 1, 'file-or-task', textImageTaskTypes)]
    fields.push(flag('enable_image_autofix', 'Enhance source image', false))
  }
  fields.push(numeric('model_seed', 'Geometry seed'))
  if (modernH) fields.push(select('geometry_quality', 'Geometry quality', ['standard', 'detailed'], 'standard',
    { help: 'Detailed uses Ultra geometry.' }), flag('generate_parts', 'Generate segmented parts', false,
    { help: 'Parts are untextured triangles. PBR, quad output and smart low-poly are disabled.' }))
  if (!parts && (modernH || p2)) fields.push(flag('quad', 'Quad mesh', false))
  if (!parts && modernH) fields.push(flag('smart_low_poly', 'Smart low-poly', false))

  const min = pSeries ? (p2 ? 48 : 50) : smartLow ? 500 : 1
  const max = p2 ? (quad ? 25000 : 50000) : pSeries ? 20000
    : smartLow ? (quad ? 10000 : 20000) : quad ? 150000 : settings.geometry_quality === 'detailed' ? 2000000
      : model === 'v3.1-20260211' ? 1500000 : modernH ? 1000000 : 500000
  fields.push(numeric('face_limit', 'Face limit', { min, max,
    help: quad && modernH ? 'Tripo defaults to 10,000 faces for quad output.' : 'Leave blank for adaptive topology.' }))
  if (!parts) fields.push(flag('texture', 'Generate textures', true))
  if (textured) {
    fields.push(flag('pbr', 'PBR material maps', true), numeric('texture_seed', 'Texture seed'),
      select('texture_version', 'Texture model', textureModels, undefined,
        { help: 'Default follows geometry. Explicit v3.5 enables lighting removal by default.' }))
    const effectiveTexture = settings.texture_version ?? (modernH || pSeries ? textureModels[0] : textureModels[2])
    if (modernH || pSeries) fields.push(textureQuality(effectiveTexture !== textureModels[2]))
    if (effectiveTexture !== textureModels[2]) fields.push(flag('delight', 'Remove baked lighting', settings.texture_version === textureModels[0]))
    if (operation !== 'text-to-model') fields.push(textureAlignment(),
      select('orientation', 'Source orientation', ['default', 'align_image'], 'default'))
  }
  if (modernH || pSeries) fields.push(flag('auto_size', 'Use real-world scale', false))
  if (modernH) fields.push(select('compress', 'Compression', ['geometry']))
  fields.push(flag('export_uv', 'Unwrap UVs', true), select('export_orientation', 'Forward axis', axis, undefined,
    { help: 'For later processing, leave unset and change the axis on final export.' }))
  if (quad && modernH) notes.push('H-series quad generation returns FBX rather than GLB.')
  return { slots, fields, ...(quad && modernH && { output: 'file' }), note: notes.join(' ') || undefined }
}

export function applyMeshGenerationInputs(config: TripoConfig, inputs: TripoInputs, body: Record<string, unknown>): void {
  if (config.operation === 'text-to-model') {
    if (inputs.prompt.length > 1024) throw new Error('Text-to-mesh prompts allow up to 1024 characters.')
    body.prompt = inputs.prompt
  } else if (config.operation === 'image-to-model') body.input = inputs.images[0].value
  else body.inputs = config.settings.view_source === 'turnaround'
    ? [{ task_id: inputs.images[0].value }] : namedViewInputs(inputs.images)
  // PBR defaults true and can force texturing back on, including in parts mode.
  if (config.settings.generate_parts === true || config.settings.texture === false) {
    body.texture = false
    body.pbr = false
  }
}
