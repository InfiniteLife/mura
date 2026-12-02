import { CaptureUpdateAction, convertToExcalidrawElements, newElementWith, viewportCoordsToSceneCoords } from '@excalidraw/excalidraw'
import type { ExcalidrawElement } from '@excalidraw/excalidraw/element/types'
import type { BinaryFileData, ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types'
import type { GenerationConfig, GenerationJob } from '../shared/generation'
import type { ImageFile } from '../shared/project'
import { layoutGenerationStrip, resultGroupId } from './generationLayout'
import { isGenerationConnection } from './generationConnections'
import { appendGeneratedVersions } from './imageStackActions'
import { hasImageStack } from '../shared/imageStack'
import { importedGenerationOutputs } from '../shared/generationOutputs'

export const isGenerator = (element: ExcalidrawElement) => !!element.customData?.muraGenerator
export const isGenerationSource = (element: ExcalidrawElement) => !element.customData?.muraMesh && !isGenerator(element) && (element.type === 'image' || element.type === 'text' && !element.containerId || !!element.customData?.muraNote)
export function addGenerator(api: ExcalidrawImperativeAPI, config: GenerationConfig = { version: 1, provider: 'codex', prompt: '' }, sourceIds?: string[], editImageId?: string) {
  const state = api.getAppState(), selected = api.getSceneElements().filter(e => (sourceIds ? sourceIds.includes(e.id) : state.selectedElementIds[e.id]) && isGenerationSource(e))
  const input = selected.length ? { x: (Math.min(...selected.map(e => e.x)) + Math.max(...selected.map(e => e.x + e.width))) / 2, y: Math.max(...selected.map(e => e.y + e.height)) + 100 }
    : viewportCoordsToSceneCoords({ clientX: state.offsetLeft + state.width / 2, clientY: state.offsetTop + state.height / 2 - 32 }, state)
  return insertGenerator(api, config, selected, input, editImageId)
}
export function insertGenerator(api: ExcalidrawImperativeAPI, config: GenerationConfig, selected: readonly ExcalidrawElement[], input: { x: number; y: number }, editImageId?: string) {
  const cover = editImageId && selected.find(e => e.id === editImageId && e.type === 'image' && hasImageStack(e))
  const editTarget = cover ? { muraEditStack: { coverId: cover.id, collectionId: cover.customData!.muraStack.collectionId || cover.id } } : {}
  // Keep the filled native hit target for dragging/binding; the overlay draws the pill.
  const [element] = convertToExcalidrawElements([{ type: 'rectangle', x: input.x - 180, y: input.y, width: 360, height: 64, roughness: 0, strokeWidth: 1, opacity: 0,
    strokeColor: '#a58d68', backgroundColor: '#27292d', fillStyle: 'solid', roundness: { type: 3 }, customData: { muraGenerator: config, ...editTarget } }])
  let elements: readonly ExcalidrawElement[] = [...api.getSceneElementsIncludingDeleted(), element]
  for (const source of selected) elements = withGenerationConnection(elements, source.id, element.id)
  api.updateScene({ elements, appState: { selectedElementIds: { [element.id]: true }, selectedGroupIds: {}, editingGroupId: null }, captureUpdate: CaptureUpdateAction.IMMEDIATELY })
  return element.id
}
export function configureGenerator(api: ExcalidrawImperativeAPI, id: string, config: GenerationConfig) {
  api.updateScene({ elements: api.getSceneElements().map(e => e.id === id ? newElementWith(e, { customData: { ...e.customData, muraGenerator: config } }) : e), captureUpdate: CaptureUpdateAction.IMMEDIATELY })
}
export function connectGeneration(api: ExcalidrawImperativeAPI, sourceId: string, targetId: string) {
  const elements = api.getSceneElements()
  const next = withGenerationConnection(elements, sourceId, targetId)
  if (next !== elements) api.updateScene({ elements: next, captureUpdate: CaptureUpdateAction.IMMEDIATELY })
}
export function withGenerationConnection(elements: readonly ExcalidrawElement[], sourceId: string, targetId: string): readonly ExcalidrawElement[] {
  const source = elements.find(e => e.id === sourceId && !e.isDeleted), target = elements.find(e => e.id === targetId && !e.isDeleted)
  if (!source || !target || !isGenerationSource(source) || !isGenerator(target)) throw new Error('Connect text, a note, or an image to a generation node.')
  if (elements.some(e => !e.isDeleted && e.type === 'arrow' && e.customData?.muraLink === 'generation' && e.startBinding?.elementId === sourceId && e.endBinding?.elementId === targetId)) return elements
  const x = source.x + source.width / 2, y = source.y + source.height + 8
  const dx = target.x + target.width / 2 - x, dy = target.y - 8 - y
  const [arrow] = convertToExcalidrawElements([{ type: 'arrow', x, y, points: [[0, 0], [dx * .15, dy * .45], [dx * .85, dy * .55], [dx, dy]],
    roughness: 0, strokeWidth: 1, strokeColor: '#b8a788', roundness: { type: 2 }, endArrowhead: 'triangle', locked: true, opacity: 0,
    customData: { muraLink: 'generation' } }])
  if (arrow.type !== 'arrow') throw new Error('Could not create a generation connection.')
  const connected = newElementWith(arrow, { startBinding: { elementId: source.id, focus: 0, gap: 8 }, endBinding: { elementId: target.id, focus: 0, gap: 8 } })
  return [...elements.map(e => e.id === source.id || e.id === target.id ? newElementWith(e, { boundElements: [...(e.boundElements || []), { type: 'arrow', id: arrow.id }] }) : e), connected]
}
export function disconnectGeneration(api: ExcalidrawImperativeAPI, arrowId: string) {
  api.updateScene({ elements: api.getSceneElements().map(e => e.id === arrowId ? newElementWith(e, { isDeleted: true }) :
    e.boundElements?.some(b => b.id === arrowId) ? newElementWith(e, { boundElements: e.boundElements.filter(b => b.id !== arrowId) }) : e), captureUpdate: CaptureUpdateAction.IMMEDIATELY })
}
export function reconnectGeneration(api: ExcalidrawImperativeAPI, id: string, end: 'start' | 'end', itemId?: string) {
  const elements = api.getSceneElements(), link = elements.find(e => e.id === id)
  if (!link || link.type !== 'arrow' || !isGenerationConnection(link)) return
  if (!itemId) { disconnectGeneration(api, id); return }
  if (itemId === (end === 'start' ? link.startBinding?.elementId : link.endBinding?.elementId)) return
  const source = elements.find(e => e.id === (end === 'start' ? itemId : link.startBinding?.elementId))
  const target = elements.find(e => e.id === (end === 'end' ? itemId : link.endBinding?.elementId))
  if (!source || !target || !isGenerationSource(source) || !isGenerator(target)) throw new Error('Connect text, a note, or an image to a generation node.')
  if (elements.some(e => e.id !== id && e.type === 'arrow' && isGenerationConnection(e) && e.startBinding?.elementId === source.id && e.endBinding?.elementId === target.id)) { disconnectGeneration(api, id); return }
  const x = source.x + source.width / 2, y = source.y + source.height
  const dx = target.x + target.width / 2 - x, dy = target.y - y
  api.updateScene({ elements: elements.map(e => {
    if (e.id === id) return newElementWith(link, { x, y, width: Math.abs(dx), height: Math.abs(dy), points: [[0, 0], [dx, dy]] as typeof link.points,
      startBinding: { elementId: source.id, focus: 0, gap: 8 }, endBinding: { elementId: target.id, focus: 0, gap: 8 } })
    const bound = e.boundElements?.filter(b => b.id !== id) || []
    if (e.id === source.id || e.id === target.id) return newElementWith(e, { boundElements: [...bound, { type: 'arrow', id }] })
    return bound.length !== e.boundElements?.length && e.boundElements ? newElementWith(e, { boundElements: bound }) : e
  }), captureUpdate: CaptureUpdateAction.IMMEDIATELY })
}
export function protectGenerationConnections(elements: readonly ExcalidrawElement[]) {
  // Only presentation flags: leave native bindings/history intact for item-deletion undo.
  let changed = false
  const next = elements.map(e => {
    if (e.isDeleted) return e
    if (isGenerationConnection(e) && (!e.locked || e.opacity !== 0)) { changed = true; return newElementWith(e, { locked: true, opacity: 0 }) }
    return e
  })
  return changed ? next : null
}
export async function addGenerationResults(api: ExcalidrawImperativeAPI, job: GenerationJob, files: ImageFile[], isCurrent: () => boolean = () => true) {
  const present = importedGenerationOutputs(api.getSceneElements(), job.id)
  const state = api.getAppState(), fallback = viewportCoordsToSceneCoords({ clientX: state.offsetLeft + state.width / 2, clientY: state.offsetTop + state.height / 2 }, state)
  const shapes: Parameters<typeof convertToExcalidrawElements>[0] = [], sizes: { width: number; height: number }[] = []
  const assets: BinaryFileData[] = []
  for (const output of job.outputs) {
    if (present.has(output.id)) continue
    const file = files.find(f => f.id === output.id)
    if (!file) throw new Error('Generated image is unavailable; pending output has been kept.')
    const bitmap = await createImageBitmap(await (await fetch(file.dataURL)).blob())
    try {
      const ratio = Math.min(1, 240 / bitmap.height, 360 / bitmap.width)
      const size = { width: bitmap.width * ratio, height: bitmap.height * ratio }; sizes.push(size)
      shapes.push({ type: 'image', x: 0, y: 0, ...size, groupIds: [resultGroupId(job.id)],
        fileId: file.id as BinaryFileData['id'], status: 'saved', scale: [1, 1], customData: { name: output.name, sourceWidth: bitmap.width, sourceHeight: bitmap.height,
          muraGenerationResult: { version: 1, runId: job.id, outputId: output.id, generatorId: job.generatorId, provider: job.provider, prompt: job.prompt, sourceIds: job.sourceIds } } })
      assets.push(file as BinaryFileData)
    } finally { bitmap.close() }
  }
  if (!isCurrent()) throw new Error('Board changed before importing; generated results are still waiting.')
  if (!shapes.length) return
  const current = api.getSceneElements()
  const generator = current.find(e => e.id === job.generatorId)
  const positions = layoutGenerationStrip(current.filter(e => e.type !== 'arrow' && !e.isDeleted), generator || { ...fallback, width: 0, height: 0 }, sizes)
  shapes.forEach((shape, index) => Object.assign(shape, positions[index]))
  const alreadyAdded = importedGenerationOutputs(current, job.id)
  const images = convertToExcalidrawElements(shapes).filter(e => e.type === 'image').filter(e => !alreadyAdded.has(e.customData!.muraGenerationResult.outputId))
  if (!images.length) return
  const cover = job.stackTarget && current.find(e => e.id === job.stackTarget!.coverId && e.type === 'image' && !e.locked &&
    hasImageStack(e) && (e.customData!.muraStack.collectionId || e.id) === job.stackTarget!.collectionId)
  const all = api.getSceneElementsIncludingDeleted()
  api.addFiles(assets)
  if (cover?.type === 'image') {
    const updated = appendGeneratedVersions(cover, images)
    api.updateScene({ elements: all.map(e => e.id === cover.id ? updated : e), captureUpdate: CaptureUpdateAction.IMMEDIATELY })
    return 'stack'
  }
  api.updateScene({ elements: [...all, ...images], captureUpdate: CaptureUpdateAction.IMMEDIATELY })
  return job.stackTarget ? 'unavailable-stack' : 'board'
}
