import type { SceneElement, ImageFile } from '../shared/project'
import { isGenerationStackTarget, object, validateGenerationConfig, type GenerationRequest, type GenerationConfig, type WorkflowImport } from '../shared/generation'
import { hasImageStack } from '../shared/imageStack'
import { portableOriginal } from './originalImages'

export async function submitGeneration<T>(elements: readonly SceneElement[], files: Record<string, ImageFile>, generatorId: string, save: () => Promise<void>, start: (request: GenerationRequest) => Promise<T>): Promise<T> {
  const request = resolveGeneration(elements, files, generatorId)
  await save()
  for (const [index, reference] of request.references.entries()) {
    request.references[index] = await portableOriginal(reference)
  }
  return start(request)
}
export function mergeChosenWorkflow(elements: readonly SceneElement[], id: string, chosen: WorkflowImport): GenerationConfig | null {
  const live = elements.find(e => e.id === id && !e.isDeleted)
  if (!live || !object(live.customData) || !live.customData.muraGenerator) return null
  return { ...validateGenerationConfig(live.customData.muraGenerator), workflow: { name: chosen.name, graph: chosen.graph,
    promptInput: chosen.inputs.find(f => f.kind === 'text'), imageInputs: chosen.inputs.filter(f => f.kind === 'image').map(({ nodeId, input }) => ({ nodeId, input })) } }
}

export function resolveGeneration(elements: readonly SceneElement[], files: Record<string, ImageFile>, generatorId: string): GenerationRequest {
  const live = elements.filter(e => !e.isDeleted), byId = new Map(live.map(e => [e.id, e]))
  const generator = byId.get(generatorId)
  if (!generator || !object(generator.customData)) throw new Error('Generation node is missing.')
  const config = validateGenerationConfig(generator.customData.muraGenerator)
  const sourceIds: string[] = []
  for (const element of live) {
    if (element.type !== 'arrow' || !object(element.customData) || element.customData.muraLink !== 'generation') continue
    if (!object(element.endBinding) || element.endBinding.elementId !== generatorId) continue
    if (!object(element.startBinding) || typeof element.startBinding.elementId !== 'string') throw new Error('A connected input is missing. Reconnect or remove its arrow.')
    if (!sourceIds.includes(element.startBinding.elementId)) sourceIds.push(element.startBinding.elementId)
  }
  const prompts = [config.prompt.trim()].filter(Boolean), references: GenerationRequest['references'] = []
  for (const id of sourceIds) {
    const source = byId.get(id)
    if (!source) throw new Error('A connected input is missing. Reconnect or remove its arrow.')
    if (source.type === 'image') {
      if (object(source.customData) && source.customData.muraMesh) throw new Error('Use a still image rather than a mesh card as a generation input.')
      const original = typeof source.fileId === 'string' && files[source.fileId]
      if (!original) throw new Error('A connected image original is unavailable.')
      references.push({ elementId: source.id, name: object(source.customData) && typeof source.customData.name === 'string' ? source.customData.name : 'Reference', mimeType: original.mimeType, dataURL: original.dataURL })
    } else {
      const text = source.type === 'text' ? source.text : object(source.customData) && !source.customData.muraGenerator
        ? live.filter(e => e.type === 'text' && e.containerId === source.id).map(e => e.text).join('\n') : undefined
      if (typeof text !== 'string' || !text.trim()) throw new Error('Connect a text item, note, or image. Connect a generator\'s result image, not the generator itself.')
      prompts.push(text.trim())
    }
  }
  const prompt = prompts.join('\n\n')
  if (config.provider === 'codex' && !prompt) throw new Error('Connect text or enter a prompt before generating.')
  const target = generator.customData.muraEditStack
  const cover = isGenerationStackTarget(target) && sourceIds.includes(target.coverId) ? byId.get(target.coverId) : undefined
  const stackTarget = cover?.type === 'image' && hasImageStack(cover) && object(cover.customData) &&
    (cover.customData.muraStack.collectionId || cover.id) === target.collectionId ? { ...target } : undefined
  return { generatorId, config, prompt, sourceIds, references, ...(stackTarget && { stackTarget }) }
}
