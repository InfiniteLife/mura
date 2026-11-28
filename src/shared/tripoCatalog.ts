import { applyImageInputs, describeImageStage } from './tripoCatalogImages'
import { applyMeshGenerationInputs, describeMeshGeneration } from './tripoCatalogMeshes'
import { applyProcessingInputs, describeProcessing } from './tripoCatalogProcessing'
import { isStudioStep, studioModels, studioRequest, studioStage } from './tripoStudioSteps'
import {
  editImageModels, meshModels, textureModels, type TripoConfig, type TripoDescriptor,
  type TripoField, type TripoInputs, type TripoOutputKind, type TripoSetting, type TripoSlot,
} from './tripoCatalogSchema'
export type { TripoConfig, TripoDescriptor, TripoField, TripoInputs, TripoOutputKind, TripoSetting, TripoSlot } from './tripoCatalogSchema'

type Operation = Pick<TripoDescriptor, 'id' | 'label' | 'group' | 'path' | 'models' | 'output' | 'maxCount'>
function operation(id: string, label: string, group: string, path: string, output: TripoOutputKind, models: readonly string[] = [], maxCount = 1): Operation {
  return { id, label, group, path, output, models, maxCount }
}
export const TRIPO_OPERATIONS: readonly Operation[] = [
  operation('studio-text-to-model', 'Studio text to mesh', 'Studio MCP', 'tripo_text_to_model', 'mesh', studioModels),
  operation('studio-image-to-model', 'Studio image to mesh', 'Studio MCP', 'tripo_image_to_model', 'mesh', studioModels),
  operation('text-to-image', 'Text to image', 'Images', '/generation/text-to-image', 'image', ['seedream_v4', ...editImageModels], 4),
  operation('image-to-image', 'Edit or fuse images', 'Images', '/generation/image-to-image', 'image', editImageModels, 4),
  operation('image-to-multiview', 'Generate turnaround', 'Views', '/generation/image-to-multiview', 'views'),
  operation('edit-multiview', 'Edit turnaround views', 'Views', '/generation/edit-multiview', 'views'),
  operation('text-to-model', 'Text to mesh', 'Mesh generation', '/generation/text-to-model', 'mesh', meshModels),
  operation('image-to-model', 'Image to mesh', 'Mesh generation', '/generation/image-to-model', 'mesh', meshModels),
  operation('multiview-to-model', 'Views to mesh', 'Mesh generation', '/generation/multiview-to-model', 'mesh', meshModels),
  operation('image-to-splat', 'Image to Gaussian splat', 'Mesh generation', '/generation/image-to-splat', 'file'),
  operation('import-model', 'Import model', 'Processing', '/models/import', 'mesh'),
  operation('texture', 'Texture mesh', 'Processing', '/models/texture', 'mesh', textureModels),
  operation('segment', 'Segment mesh', 'Processing', '/mesh/segment', 'mesh', ['v1.0-20250506', 'v2.0-20260430']),
  operation('smartsegment-image', 'Smart segment image', 'Processing', '/mesh/smartsegment', 'mesh'),
  operation('smartsegment-model', 'Smart segment GLB', 'Processing', '/mesh/smartsegment', 'mesh'),
  operation('complete', 'Complete mesh parts', 'Processing', '/mesh/complete', 'mesh', ['v1.0-20250506']),
  operation('retopology', 'Retopology', 'Processing', '/mesh/decimate', 'mesh', ['v2.0', 'v3.0', 'v1.0']),
  operation('smart-uv', 'Smart UV', 'Processing', '/mesh/uv', 'mesh', ['default']),
  operation('rig-check', 'Check riggability', 'Animation', '/animations/rig-check', 'report'),
  operation('rig', 'Auto rig', 'Animation', '/animations/rig', 'mesh', ['v1.0-20240301', 'v2.5-20260210', 'v3.0-20260909']),
  operation('retarget', 'Retarget animation', 'Animation', '/animations/retarget', 'mesh'),
  operation('export', 'Convert and export', 'Export', '/models/convert', 'file'),
]
const operations = new Map(TRIPO_OPERATIONS.map(item => [item.id, item]))
function getOperation(id: unknown): Operation {
  const found = typeof id === 'string' && operations.get(id)
  if (!found) throw new Error('Unknown Tripo operation.')
  return found
}
export function defaultTripoConfig(operation = 'text-to-image'): TripoConfig {
  const { models, maxCount } = getOperation(operation)
  return { operation, ...(models.length > 0 && { model: models[0] }), ...(maxCount > 1 && { count: 1 }), settings: {} }
}

export function describeTripo(config: TripoConfig): TripoDescriptor {
  const op = getOperation(config.operation)
  const model = config.model ?? op.models[0]
  if (model !== undefined && !op.models.includes(model)) throw new Error('Unsupported Tripo model for ' + op.label + '.')
  const effective = { ...config, model }
  const stage = isStudioStep(op.id) ? studioStage(effective) : op.id.endsWith('-to-model') ? describeMeshGeneration(effective)
    : op.path.startsWith('/generation/') ? describeImageStage(effective) : describeProcessing(effective)
  return { ...op, ...stage }
}

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null)
}
function assertField(field: TripoField, value: unknown): asserts value is TripoSetting {
  if (field.kind === 'select' && (typeof value !== 'string' || !field.options?.includes(value))) {
    throw new Error('Unsupported ' + field.label + ' for this configuration.')
  }
  if (field.kind === 'boolean' && typeof value !== 'boolean') throw new Error(field.label + ' must be on or off.')
  if (field.kind === 'integer' || field.kind === 'number') {
    if (typeof value !== 'number' || !Number.isFinite(value) || (field.kind === 'integer' && !Number.isSafeInteger(value)) ||
      (field.min !== undefined && value < field.min) || (field.max !== undefined && value > field.max)) {
      const bounds = [field.min !== undefined && 'minimum ' + field.min, field.max !== undefined && 'maximum ' + field.max].filter(Boolean)
      throw new Error('Invalid ' + field.label + (bounds.length ? ' (' + bounds.join(', ') + ')' : '') + '.')
    }
  }
  if (field.kind === 'text' && (typeof value !== 'string' || value.length > (field.maxLength ?? 10000))) {
    throw new Error(field.label + ' must be text up to ' + (field.maxLength ?? 10000) + ' characters.')
  }
}

/** Strict at both the saved-board boundary and the main-process submission boundary. */
export function validateTripoConfig(value: unknown): TripoConfig {
  if (!record(value) || !record(value.settings) || Object.keys(value).some(key => !['operation', 'model', 'count', 'settings'].includes(key))) {
    throw new Error('Invalid Tripo settings.')
  }
  const op = getOperation(value.operation)
  const config = defaultTripoConfig(op.id)
  if (value.model !== undefined) {
    if (typeof value.model !== 'string' || !op.models.includes(value.model)) throw new Error('Unsupported model for ' + op.label + '.')
    config.model = value.model
  }
  if (value.count !== undefined) {
    if (typeof value.count !== 'number' || !Number.isInteger(value.count) || value.count < 1 || value.count > op.maxCount) {
      throw new Error(op.label + ' allows a count from 1 to ' + op.maxCount + '.')
    }
    config.count = value.count
  }
  const entries = Object.entries(value.settings)
  if (entries.length > 64 || entries.some(([, v]) => !['string', 'number', 'boolean'].includes(typeof v))) {
    throw new Error('Invalid Tripo control settings.')
  }
  const stage = describeTripo({ ...config, settings: value.settings as TripoConfig['settings'] })
  const activeFields = new Map(stage.fields.map(field => [field.key, field]))
  for (const [key, v] of entries) {
    const field = activeFields.get(key)
    if (!field) throw new Error('Tripo control ' + key + ' is not available for ' + op.label + ' with these settings.')
    assertField(field, v)
    config.settings[key] = v
  }
  return config
}

/** Only for a deliberate UI edit: remove obsolete selections after switching a model or mode. */
export function reconcileTripoSettings(config: TripoConfig): TripoConfig {
  let settings = { ...config.settings }
  // Discarding a controlling value may restore a different default and change downstream fields.
  for (let pass = 0; pass <= Object.keys(config.settings).length; pass++) {
    const next: TripoConfig['settings'] = {}
    for (const field of describeTripo({ ...config, settings }).fields) {
      if (!Object.hasOwn(settings, field.key)) continue
      const value = settings[field.key]
      try { assertField(field, value); next[field.key] = value } catch { /* The previous mode's value does not fit. */ }
    }
    if (Object.keys(next).length === Object.keys(settings).length) return { ...config, settings: next }
    settings = next
  }
  return { ...config, settings }
}

const file = /^file_[a-zA-Z0-9_-]{1,250}$/
const task = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
function checkSource(slot: TripoSlot, value: unknown): void {
  if (typeof value !== 'string' || !((slot.source !== 'task' && file.test(value)) || (slot.source !== 'file' && task.test(value)))) {
    throw new Error(slot.label + ' requires ' + (slot.source === 'task' ? 'a successful Tripo task ID' :
      slot.source === 'file' ? 'an uploaded Tripo file token' : 'a Tripo task ID or uploaded file token') + '.')
  }
}
function validateInputs(slots: TripoSlot[], raw: TripoInputs, studio: boolean): TripoInputs {
  if (!raw || typeof raw.prompt !== 'string' || raw.prompt.length > 100000 || !Array.isArray(raw.images) || raw.images.length > 16) {
    throw new Error('Invalid Tripo inputs (up to 16 reference images).')
  }
  const prompt = raw.prompt.trim()
  const bound = new Map(slots.map(slot => [slot.role, { slot, count: 0 }]))
  const bind = (role: string, kind: TripoSlot['kind'], value: unknown) => {
    const binding = bound.get(role)
    if (!binding || binding.slot.kind !== kind) throw new Error('Unexpected ' + kind + ' input: ' + role + '.')
    if (++binding.count > binding.slot.max) throw new Error(binding.slot.label + ' accepts up to ' + binding.slot.max + ' connection(s).')
    if (studio && kind === 'image') {
      // A Studio object key is opaque. It is never resolved as a local path or URL.
      if (typeof value !== 'string' || !value.length || value.length > 1024 || /[\x00-\x1f]/.test(value)) throw new Error('Invalid Studio upload key.')
    } else if (kind !== 'prompt') checkSource(binding.slot, value)
  }
  if (prompt) bind('prompt', 'prompt', prompt)
  if (raw.mesh !== undefined) bind('mesh', 'mesh', raw.mesh)
  for (const image of raw.images) {
    if (!image || typeof image.role !== 'string') throw new Error('Invalid Tripo image role.')
    bind(image.role, 'image', image.value)
  }
  for (const { slot, count } of bound.values()) {
    if (count < slot.min) throw new Error(slot.label + ' is required.')
  }
  return { ...raw, prompt }
}

export function buildTripoRequest(value: TripoConfig, rawInputs: TripoInputs): { path: string; body: Record<string, unknown> } {
  const config = validateTripoConfig(value)
  const stage = describeTripo(config)
  const studio = isStudioStep(stage.id)
  const inputs = validateInputs(stage.slots, rawInputs, studio)
  if (studio) return { path: stage.path, body: studioRequest(config, inputs) }
  const body: Record<string, unknown> = config.model ? { model: config.model } : {}
  for (const field of stage.fields) {
    const selected = config.settings[field.key] ?? (field.required ? field.default : undefined)
    if (field.required && selected === undefined) throw new Error(field.label + ' is required.')
    if (selected !== undefined && selected !== '' && !field.local) body[field.key] = selected
  }
  if (stage.id.endsWith('-to-model')) applyMeshGenerationInputs(config, inputs, body)
  else if (stage.path.startsWith('/generation/')) applyImageInputs(config, inputs, body)
  else applyProcessingInputs(config, inputs, body)
  return { path: stage.path, body }
}
