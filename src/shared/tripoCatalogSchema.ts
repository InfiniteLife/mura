export type TripoSetting = string | number | boolean
export interface TripoConfig {
  operation: string
  model?: string
  count?: number
  settings: Record<string, TripoSetting>
}
export interface TripoInputs {
  prompt: string
  images: { role: string; value: string }[]
  mesh?: string
}
export interface TripoField {
  key: string
  label: string
  kind: 'select' | 'boolean' | 'integer' | 'number' | 'text'
  options?: readonly string[]
  default?: TripoSetting
  min?: number
  max?: number
  maxLength?: number
  required?: boolean
  structured?: import('./tripoStudioSchema').StudioSchema
  unicodeLength?: boolean
  help?: string
  /** A UI choice, not a top-level API parameter. */
  local?: boolean
}
export interface TripoSlot {
  role: string
  label: string
  kind: 'prompt' | 'image' | 'mesh'
  min: number
  max: number
  source: 'text' | 'file' | 'task' | 'file-or-task'
  taskTypes?: readonly string[]
}
export type TripoOutputKind = 'image' | 'views' | 'mesh' | 'file' | 'report'
export interface TripoStage {
  fields: TripoField[]
  slots: TripoSlot[]
  note?: string
  output?: TripoOutputKind
}
export interface TripoDescriptor extends TripoStage {
  id: string
  label: string
  group: string
  path: string
  models: readonly string[]
  output: TripoOutputKind
  maxCount: number
}

export const select = (key: string, label: string, options: readonly string[], initial?: string, extra?: Partial<TripoField>): TripoField =>
  ({ key, label, kind: 'select', options, default: initial, ...extra })
export const flag = (key: string, label: string, initial: boolean, extra?: Partial<TripoField>): TripoField =>
  ({ key, label, kind: 'boolean', default: initial, ...extra })
export const numeric = (key: string, label: string, extra?: Partial<TripoField>): TripoField =>
  ({ key, label, kind: 'integer', ...extra })
export const textField = (key: string, label: string, maxLength: number, extra?: Partial<TripoField>): TripoField =>
  ({ key, label, kind: 'text', maxLength, ...extra })
export const promptSlot = (required: boolean): TripoSlot =>
  ({ role: 'prompt', kind: 'prompt', source: 'text', label: 'Prompt', min: required ? 1 : 0, max: 1 })
export const imageSlot = (role: string, label: string, min: number, max = 1, source: TripoSlot['source'] = 'file', taskTypes?: readonly string[]): TripoSlot =>
  ({ role, label, kind: 'image', min, max, source, taskTypes })
export const geometryTaskTypes = ['text_to_model', 'image_to_model', 'multiview_to_model', 'import_model']
export const meshSlot = (source: TripoSlot['source'] = 'file-or-task', label = 'Mesh', taskTypes?: readonly string[]): TripoSlot =>
  ({ role: 'mesh', kind: 'mesh', label, min: 1, max: 1, source, taskTypes: taskTypes ?? (source === 'file-or-task' ? geometryTaskTypes : undefined) })
export const VIEWS = ['front', 'left', 'back', 'right'] as const
export const viewSlots = () => VIEWS.map(view => imageSlot(view, view[0].toUpperCase() + view.slice(1) + ' view', view === 'front' ? 1 : 0))
export const namedViewInputs = (images: TripoInputs['images']) => {
  if (images.length < 2) throw new Error('Connect a front view and at least one other named view.')
  return VIEWS.flatMap(role => images.filter(image => image.role === role).map(image => ({ [role]: image.value })))
}
export const textImageTaskTypes = ['text_to_image', 'image_to_image']
export const meshModels = ['v3.1-20260211', 'v3.0-20250812', 'v2.5-20250123', 'P1-20260311', 'P2-20260801']
export const textureModels = ['v3.5-20260815', 'v3.0-20250812', 'v2.5-20250123']
export const editImageModels = ['seedream_v5', 'banana', 'banana_pro', 'banana2', 'chat_image_1.5', 'chat_image_2',
  'chat_image_2.5_flare', 'chat_image_2.5_sunburst']
export const axis = ['+x', '-x', '+y', '-y']
export const textureQuality = (fast: boolean) => select('texture_quality', 'Texture quality',
  [...fast ? ['fast'] : [], 'standard', 'detailed', 'extreme'], 'standard', { help: 'Extreme uses 8K textures and costs extra credits.' })
export const textureAlignment = () => select('texture_alignment', 'Texture alignment', ['original_image', 'geometry'], 'original_image')
export const partsField = () => textField('part_names', 'Part names', 4000, {
  local: true, help: 'Optional names from segmentation, separated by commas or new lines. Leave blank for all parts.',
})
