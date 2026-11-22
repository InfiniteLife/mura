import {
  flag, imageSlot, numeric, promptSlot, select, textField, textImageTaskTypes, VIEWS,
  type TripoConfig, type TripoField, type TripoInputs, type TripoStage,
} from './tripoCatalogSchema'

const bananaPixels = ['1024x1024', '832x1248', '1248x832', '864x1184', '1184x864', '896x1152', '1152x896', '768x1344', '1344x768', '1536x672']
const ratios = ['1:1', '2:3', '3:2', '3:4', '4:3', '4:5', '5:4', '9:16', '16:9', '21:9']
const chatSizes = ['1024x1024', '1536x1024', '1024x1536', '2048x2048', '2048x1152', '3840x2160', '2160x3840', 'auto']

function imageFields({ operation, model = '', settings }: TripoConfig): TripoField[] {
  const editing = operation === 'image-to-image'
  const banana = model.startsWith('banana')
  const seedream = model.startsWith('seedream')
  const legacyChat = model === 'chat_image_1.5'
  const chat25 = model.startsWith('chat_image_2.5')
  const fields: TripoField[] = []
  const customSize = seedream || model === 'banana_pro' || model.startsWith('chat_image_2')
  if (customSize) fields.push(select('size_mode', 'Size entry', ['preset', 'pixels'], 'preset', { local: true }))
  if (customSize && settings.size_mode === 'pixels') {
    const max = model.startsWith('chat_image_2') ? 3840 : undefined
    fields.push(...['width', 'height'].map(key => numeric(key, key === 'width' ? 'Width (pixels)' : 'Height (pixels)', {
      local: true, required: true, min: 1, max,
    })))
  } else {
    const options = model === 'seedream_v4' ? ['2048x2048', '2K', '4K']
      : model === 'seedream_v5' ? ['2048x2048', '2K', '3K'] : model === 'banana' ? bananaPixels
        : model === 'banana_pro' ? ['1K', '2K', '4K'] : model === 'banana2' ? ['0.5K', '1K', '2K', '4K']
          : legacyChat ? ['1024x1024', '1024x1536', '1536x1024', 'auto'] : chatSizes
    // Plain banana's implicit 2K is not one of its permitted explicit sizes.
    const initial = model === 'banana' ? undefined : banana ? '2K' : legacyChat ? 'auto' : '2048x2048'
    fields.push(select('size', 'Output size', options, initial))
  }
  if (banana) fields.push(select('aspect_ratio', 'Aspect ratio',
    model === 'banana2' ? [...ratios, '1:8', '1:4', '4:1', '8:1'] : ratios, undefined,
    { help: 'If both size and ratio are omitted, Tripo uses 1:1.' }))
  if (model.startsWith('chat_image_2')) fields.push(select('quality', 'Rendering quality', chat25
    ? ['low', 'medium', 'high', 'xhigh', 'max'] : ['low', 'medium', 'high'], 'low',
    { help: 'High and above cost more credits.' }))
  fields.push(select('output_format', 'Image format', ['png', 'jpeg'], 'png'))
  if (chat25) fields.push(select('background', 'Background',
    settings.output_format === 'jpeg' ? ['auto', 'opaque'] : ['auto', 'opaque', 'transparent']))
  if (seedream && !editing) fields.push(flag('watermark', 'Add watermark', false))
  fields.push(select('template', editing ? 'Editing template' : 'Generation template',
    [editing ? '3d_enhance' : 'asset_extraction', 'character_completion', 't_pose', 'variants', 'figure']))
  return fields
}

export function describeImageStage(config: TripoConfig): TripoStage {
  const { operation, model = '', settings } = config
  if (operation === 'image-to-multiview') return { slots: [imageSlot('image', 'Source image', 1)], fields: [],
    note: 'Creates named front, left, back and right views from one image. Available views are returned individually.' }
  if (operation === 'edit-multiview') return {
    slots: [imageSlot('views', 'Original Tripo turnaround', 1, 1, 'task', ['image_to_multiview'])],
    fields: VIEWS.map(view => textField(view + '_prompt', view[0].toUpperCase() + view.slice(1) + ' edit', 1024, { local: true })),
    note: 'Connect a view from the original Tripo turnaround, not an arbitrary image. Enter an edit for at least one view present in that set.',
  }
  if (operation === 'image-to-splat') return { slots: [imageSlot('image', 'Source image', 1)],
    fields: [numeric('model_seed', 'Generation seed')], note: 'Generates a Gaussian splat file, not a triangle mesh.' }
  const editing = operation === 'image-to-image'
  const slots = [promptSlot(!editing || !settings.template)]
  if (editing) slots.push(imageSlot('image', 'Reference images', 1, model.startsWith('seedream') ? 4 : model.startsWith('banana') ? 10 : 16,
    'file-or-task', textImageTaskTypes))
  const notes = []
  if (editing) notes.push('PNG or JPEG recommended. Each reference: at most 20 MB and 36 MP, at least 14 px per edge, aspect ratio 1:3 to 3:1.')
  if (model === 'chat_image_1.5') notes.push('Tripo lists this model for retirement on December 1, 2026.')
  return { slots, fields: imageFields(config), note: notes.join(' ') || undefined }
}

function customSize({ model, settings }: TripoConfig): string {
  const width = Number(settings.width)
  const height = Number(settings.height)
  const area = width * height
  const ratio = Math.max(width / height, height / width)
  if (!Number.isSafeInteger(area)) throw new Error('Enter valid pixel dimensions.')
  if (model?.startsWith('chat_image_2') && (width % 16 || height % 16 || ratio > 3 || area < 655360 || area > 8294400)) {
    throw new Error('Custom chat image size requires multiples of 16, aspect ratio up to 3:1, and 655360 to 8294400 pixels.')
  }
  if (model?.startsWith('seedream')) {
    // The v5 gateway has a tighter 10.40 MP ceiling than the provider's 4K models.
    const maxPixels = model === 'seedream_v5' ? 10_400_000 : 4096 * 4096
    if (ratio > 16 || area < 2560 * 1440 || area > maxPixels) {
      throw new Error('The custom pixel size or aspect ratio is outside this Seedream model\'s limits.')
    }
  }
  return width + 'x' + height
}

export function applyImageInputs(config: TripoConfig, inputs: TripoInputs, body: Record<string, unknown>): void {
  const { operation, settings } = config
  const { images, prompt } = inputs
  if (operation === 'text-to-image' || operation === 'image-to-image') {
    if (prompt) body.prompt = prompt
    if (settings.size_mode === 'pixels') body.size = customSize(config)
    if (images.length === 1) body.input = images[0].value
    else if (images.length > 1) body.inputs = images.map(image => image.value)
    return
  }
  body.input = images[0].value
  if (operation === 'edit-multiview') {
    const prompts = VIEWS.flatMap(view => {
      const prompt = String(settings[view + '_prompt'] ?? '').trim()
      return prompt ? [{ view, prompt }] : []
    })
    if (!prompts.length) throw new Error('Enter an edit instruction for at least one named view.')
    body.prompts = prompts
  }
}
