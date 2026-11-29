import { CaptureUpdateAction, newElementWith } from '@excalidraw/excalidraw'
import type { ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types'
import type { ExcalidrawElement } from '@excalidraw/excalidraw/element/types'
import { validateGenerationConfig } from '../../shared/generation'
import { tripoNode, type TripoNode } from '../../shared/tripo'
import { withGenerationConnection } from '../generationElements'

export function convertTripoImageGenerator(api: ExcalidrawImperativeAPI, id: string, replacement?: TripoNode) {
  let elements: readonly ExcalidrawElement[] = api.getSceneElementsIncludingDeleted()
  const item = elements.find(e => e.id === id && !e.isDeleted), node = replacement ?? (item && tripoNode(item))
  if (!item || !node) throw new Error('The Tripo image step is unavailable.')
  const config = validateGenerationConfig({ version: 1, provider: 'tripo', prompt: node.prompt, tripo: node.config })
  const customData: NonNullable<typeof item.customData> = { ...item.customData, muraGenerator: config }
  delete customData.muraTripoNode
  elements = elements.map(e => e.id === id ? newElementWith(e, { customData }) : e)
  for (const input of node.inputs) elements = withGenerationConnection(elements, input.elementId, id)
  api.updateScene({ elements, captureUpdate: CaptureUpdateAction.IMMEDIATELY })
}
