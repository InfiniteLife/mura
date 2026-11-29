import { object, validateGenerationConfig } from './generation'
import type { SceneElement } from './project'
import { tripoNode, type TripoNode } from './tripo'

export const isTripoImageOperation = (operation: string) => operation === 'text-to-image' || operation === 'image-to-image'

// Resolve native generation wires from the saved scene, not renderer-supplied uploads.
export function resolveTripoNode(elements: readonly SceneElement[], id: string): TripoNode | undefined {
  const live = elements.filter(e => !e.isDeleted), byId = new Map(live.map(e => [e.id, e]))
  const item = byId.get(id)
  if (!item) return
  if (!object(item.customData) || item.customData.muraGenerator?.provider !== 'tripo') return tripoNode(item)
  const config = validateGenerationConfig(item.customData.muraGenerator)
  const inputs: TripoNode['inputs'] = [], seen = new Set<string>()
  for (const link of live) {
    if (link.type !== 'arrow' || !object(link.customData) || link.customData.muraLink !== 'generation' ||
        !object(link.endBinding) || link.endBinding.elementId !== id) continue
    const sourceId = object(link.startBinding) && link.startBinding.elementId
    const source = byId.get(sourceId)
    if (!source) throw new Error('A connected input is missing. Reconnect or remove its wire.')
    if (seen.has(source.id)) continue
    seen.add(source.id)
    inputs.push({ role: source.type === 'image' ? 'image' : 'prompt', elementId: source.id })
  }
  if (config.tripo!.operation === 'text-to-image' && inputs.some(i => i.role === 'image')) {
    throw new Error('Choose Edit or fuse images in Tripo image mode to use connected reference images.')
  }
  return { version: 1, config: config.tripo!, prompt: config.prompt, inputs }
}
