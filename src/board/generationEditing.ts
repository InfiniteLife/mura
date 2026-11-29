import type { SceneElement } from '../shared/project'
import { isGenerationStackTarget, object, validateGenerationConfig } from '../shared/generation'
import { defaultTripoConfig, describeTripo, reconcileTripoSettings } from '../shared/tripoCatalog'

const linkTo = (e: SceneElement, id: string) => !e.isDeleted && e.type === 'arrow' && object(e.customData) && e.customData.muraLink === 'generation' && object(e.endBinding) && e.endBinding.elementId === id
export const hasGeneration = (elements: readonly SceneElement[]) => elements.some(e => object(e.customData) && (e.customData.muraGenerator || e.customData.muraGenerationResult || e.customData.muraLink === 'generation'))

export function selectedSetup<T extends SceneElement>(elements: readonly T[], selected: Readonly<Record<string, boolean>>) {
  const live = elements.filter(e => !e.isDeleted), ids = new Set(live.filter(e => selected[e.id]).map(e => e.id))
  for (const e of live) if (typeof e.frameId === 'string' && ids.has(e.frameId)) ids.add(e.id)
  for (const e of live) if (typeof e.containerId === 'string' && ids.has(e.containerId)) ids.add(e.id)
  for (const e of live) if (object(e.customData) && e.customData.muraLink === 'generation' && object(e.startBinding) && object(e.endBinding) && ids.has(e.startBinding.elementId) && ids.has(e.endBinding.elementId)) ids.add(e.id)
  return live.filter(e => ids.has(e.id))
}

// Clone the selected subgraph, never bindings to objects outside it. Media stays content-addressed.
export function cloneSetup<T extends SceneElement>(elements: readonly T[], offset: { x: number; y: number }, newId: () => string = () => crypto.randomUUID()): T[] {
  const ids = new Map(elements.map(e => [e.id, newId()])), groups = new Map<string, string>()
  return elements.map(original => {
    const e: SceneElement = structuredClone(original)
    e.id = ids.get(e.id)!; e.index = null; e.version = 1; e.versionNonce = Math.floor(Math.random() * 2 ** 31); e.updated = Date.now()
    if (typeof e.x === 'number') e.x += offset.x
    if (typeof e.y === 'number') e.y += offset.y
    for (const key of ['containerId', 'frameId']) if (typeof e[key] === 'string') e[key] = ids.get(e[key] as string) || null
    for (const key of ['startBinding', 'endBinding']) if (object(e[key])) e[key] = ids.has(e[key].elementId) ? { ...e[key], elementId: ids.get(e[key].elementId) } : null
    if (Array.isArray(e.boundElements)) e.boundElements = e.boundElements.filter(b => ids.has(b.id)).map(b => ({ ...b, id: ids.get(b.id) }))
    if (Array.isArray(e.groupIds)) e.groupIds = e.groupIds.map(id => { if (!groups.has(id)) groups.set(id, `${id.startsWith('mura-results:') ? 'mura-results:' : ''}${newId()}`); return groups.get(id)! })
    if (object(e.customData) && isGenerationStackTarget(e.customData.muraEditStack)) {
      const target = e.customData.muraEditStack, coverId = ids.get(target.coverId)
      if (coverId) e.customData.muraEditStack = { ...target, coverId, collectionId: target.collectionId === target.coverId ? coverId : target.collectionId }
      else delete e.customData.muraEditStack
    }
    // Result provenance describes the actual run, not the copied setup's future runs.
    return e as T
  })
}

export function inputAssignments<T extends SceneElement>(elements: readonly T[], generatorId: string) {
  const byId = new Map(elements.filter(e => !e.isDeleted).map(e => [e.id, e])), seen = new Set<string>()
  let images = 0, prompts = 0
  return elements.filter(e => linkTo(e, generatorId)).flatMap(link => {
    const id = object(link.startBinding) ? link.startBinding.elementId : undefined, source = byId.get(id)
    if (id && seen.has(id)) return []
    if (id) seen.add(id)
    const kind = source?.type === 'image' ? 'image' : 'text'
    const index = kind === 'image' ? images++ : prompts++
    return [{ link, source, kind, index, slot: source ? `${kind === 'image' ? 'Image' : 'Prompt'} ${index + 1}` : 'Missing input' }]
  })
}

export function moveInput<T extends SceneElement>(elements: readonly T[], generatorId: string, linkId: string, direction: -1 | 1): readonly T[] {
  const assignments = inputAssignments(elements, generatorId), chosen = assignments.find(a => a.link.id === linkId)
  if (!chosen) return elements
  const peers = assignments.filter(a => a.kind === chosen.kind), index = peers.indexOf(chosen), other = peers[index + direction]
  if (!other) return elements
  const next = [...elements], a = next.indexOf(chosen.link), b = next.indexOf(other.link)
  next[a] = { ...other.link, index: null, version: Number(other.link.version || 0) + 1 }
  next[b] = { ...chosen.link, index: null, version: Number(chosen.link.version || 0) + 1 }
  return next
}

export function editingConfig(value: unknown) {
  const config = validateGenerationConfig(value)
  if (config.provider === 'comfyui' && !config.workflow?.imageInputs.length) return null
  if (config.provider === 'tripo' && config.tripo?.operation === 'text-to-image') {
    const defaults = defaultTripoConfig('image-to-image')
    config.tripo = reconcileTripoSettings({ ...config.tripo, operation: defaults.operation,
      model: config.tripo.model && describeTripo(defaults).models.includes(config.tripo.model) ? config.tripo.model : defaults.model })
  }
  return { ...config, prompt: '' }
}
export function itemAtPoint<T extends SceneElement>(elements: readonly T[], point: { x: number; y: number }) {
  for (let i = elements.length - 1; i >= 0; i--) {
    const e = elements[i]
    if (e.isDeleted || object(e.customData) && e.customData.muraLink === 'generation') continue
    if (![e.x, e.y, e.width, e.height].every(Number.isFinite)) continue
    const x = point.x - Number(e.x) - Number(e.width) / 2, y = point.y - Number(e.y) - Number(e.height) / 2, angle = Number(e.angle || 0)
    if (Math.abs(x * Math.cos(angle) + y * Math.sin(angle)) <= Number(e.width) / 2 && Math.abs(y * Math.cos(angle) - x * Math.sin(angle)) <= Number(e.height) / 2) return e
  }
}
const preference = 'mura-last-image-edit'
export function rememberEditingConfig(value: unknown) {
  const config = editingConfig(value)
  if (config) localStorage.setItem(preference, JSON.stringify(config))
}
export function lastEditingConfig() {
  const saved = localStorage.getItem(preference)
  if (!saved) return { version: 1 as const, provider: 'codex' as const, prompt: '' }
  const config = editingConfig(JSON.parse(saved))
  if (!config) throw new Error('The remembered editing workflow has no image input. Choose an image workflow on a generator first.')
  return config
}
