import { useLayoutEffect } from 'react'
import { CaptureUpdateAction } from '@excalidraw/excalidraw'
import type { ExcalidrawElement } from '@excalidraw/excalidraw/element/types'
import type { ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types'
import type { GenerationConfig } from '../shared/generation'
import { defaultTripoConfig, describeTripo, TRIPO_OPERATIONS } from '../shared/tripoCatalog'
import { isStudioStep } from '../shared/tripoStudioSteps'
import { tripoMarker } from '../shared/tripo'
import { insertGenerator } from './generationElements'
import { bindViews, fits, insertTripoNode } from './tripo/elements'
import { TreeMenu, type TreeMenuAction } from './TreeMenu'

export type ImageConnectionDrop = {
  sources: readonly ExcalidrawElement[]
  clientX: number; clientY: number
  point: { x: number; y: number }
}

// Details can shrink the canvas after the drop. Pan just far enough to
// reveal the pill without changing the chosen scene point or zoom.
function revealNode(api: ExcalidrawImperativeAPI, board: HTMLElement, id: string) {
  const { selectedElementIds, scrollX, scrollY, zoom } = api.getAppState()
  if (!board.isConnected || !selectedElementIds[id]) return
  const node = api.getSceneElements().find(e => e.id === id)
  if (!node) return
  function scroll(position: number, size: number, offset: number, viewport: number) {
    const min = 16 / zoom.value - position, max = (viewport - 16) / zoom.value - position - size
    return max < min ? (min + max) / 2 : Math.max(min, Math.min(max, offset))
  }
  const x = scroll(node.x, node.width, scrollX, board.clientWidth), y = scroll(node.y, node.height, scrollY, board.clientHeight)
  if (x !== scrollX || y !== scrollY) api.updateScene({ appState: { scrollX: x, scrollY: y }, captureUpdate: CaptureUpdateAction.NEVER })
}

export function ImageConnectionMenu({ api, drop, anchor, generationEnabled, tripoEnabled, close, details, error }: {
  api: ExcalidrawImperativeAPI; drop: ImageConnectionDrop; anchor: HTMLElement
  generationEnabled: boolean; tripoEnabled: boolean
  close: () => void; details: () => void; error: (message: string) => void
}) {
  const { sources, point } = drop
  const actions: TreeMenuAction[] = []
  function offer(group: string, label: string, create: () => string) {
    actions.push({ group, label, run: () => {
      const live: readonly ExcalidrawElement[] = api.getSceneElements()
      if (api.getAppState().viewModeEnabled || !sources.every(e => live.includes(e))) return
      try {
        const id = create()
        details()
        requestAnimationFrame(() => revealNode(api, anchor, id))
      } catch (reason) { error(String(reason)) }
    } })
  }
  function generator(label: string, config: GenerationConfig) {
    offer('Image generation', label, () => {
      api.setActiveTool({ type: 'selection' })
      return insertGenerator(api, config, sources, point)
    })
  }
  if (generationEnabled) {
    generator('Codex', { version: 1, provider: 'codex', prompt: '' })
    generator('ComfyUI', { version: 1, provider: 'comfyui', prompt: '' })
  }
  if (tripoEnabled) {
    const edit = defaultTripoConfig('image-to-image')
    const model = describeTripo(edit).models.find(model =>
      describeTripo({ ...edit, model }).slots.some(s => s.kind === 'image' && s.max >= sources.length))
    if (model) generator('Tripo (API)', { version: 1, provider: 'tripo', prompt: '', tripo: { ...edit, model } })

    for (const op of TRIPO_OPERATIONS) {
      if (op.id === edit.operation) continue
      const config = defaultTripoConfig(op.id)
      if (op.id === 'multiview-to-model' && sources.length === 1 &&
          ['image_to_multiview', 'edit_multiview'].includes(tripoMarker(sources[0])?.taskType ?? '')) {
        config.settings.view_source = 'turnaround'
      }
      // Fill named views in slot order, never duplicating an image or
      // silently dropping part of a result strip.
      const slots = describeTripo(config).slots.filter(s => s.kind === 'image').flatMap(s => Array.from({ length: s.max }, () => s))
      if (slots.length < sources.length || !sources.every((source, i) => fits(slots[i], source, op.id))) continue
      offer(isStudioStep(op.id) ? 'Tripo Studio' : 'Tripo API', op.label, () => {
        const inputs = slots.some(slot => slot.role === 'front') ? bindViews(sources)
          : sources.map((source, i) => ({ role: slots[i].role, elementId: source.id }))
        return insertTripoNode(api, { version: 1, config, inputs, prompt: '' }, point)
      })
    }
  }
  const available = actions.length > 0
  useLayoutEffect(() => {
    if (!available) { close(); return }
    const { scrollX, scrollY, zoom } = api.getAppState()
    return api.onChange((elements: readonly ExcalidrawElement[], state) => {
      if (state.viewModeEnabled || state.scrollX !== scrollX || state.scrollY !== scrollY || state.zoom.value !== zoom.value ||
          !sources.every(e => !e.isDeleted && elements.includes(e))) close()
    })
  }, [api, available, close, sources])
  return <TreeMenu x={drop.clientX} y={drop.clientY} anchor={anchor} close={close} actions={actions}
    label={sources.length === 1 ? 'Create connected node' : `Create node from ${sources.length} images`} />
}
