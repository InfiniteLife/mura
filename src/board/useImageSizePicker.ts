import { useEffect, useEffectEvent, useRef, type RefObject } from 'react'
import { CaptureUpdateAction, newElementWith, updateBoundElements } from '@excalidraw/excalidraw'
import type { ExcalidrawImperativeAPI, PointerDownState } from '@excalidraw/excalidraw/types'
import type { ExcalidrawImageElement, SceneElementsMap } from '@excalidraw/excalidraw/element/types'
import { boardShortcutBlocked } from './boardShortcuts'

type Size = { width: number; height: number }
const validSize = ({ width, height }: Size) => Number.isFinite(width) && Number.isFinite(height) && width > 0 && height > 0

export function useImageSizePicker(api: ExcalidrawImperativeAPI | null, container: RefObject<HTMLElement | null>, revision: number, ready: () => boolean, message: (text: string) => void) {
  // Board units, not screen pixels or source resolution. Retained across tab switches only for this session.
  const picked = useRef<Size | null>(null)
  const gesture = useRef<{ state: PointerDownState; size: Size; revision: number } | null>(null)
  const onDown = useEffectEvent<Parameters<ExcalidrawImperativeAPI['onPointerDown']>[0]>((tool, state, event) => {
    gesture.current = null
    if (!api || !ready() || tool.type !== 'selection' || event.button !== 0 || !event.isPrimary || !event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || state.resize.isResizing || api.getAppState().croppingElementId || boardShortcutBlocked(api, event.target)) return
    const image = state.hit.element
    if (image?.type === 'image' && validSize(image)) gesture.current = { state, size: { width: image.width, height: image.height }, revision }
  })
  const onUp = useEffectEvent<Parameters<ExcalidrawImperativeAPI['onPointerUp']>[0]>((_tool, state, event) => {
    const click = gesture.current; gesture.current = null
    // Use the editor's gesture result: Alt-drag and Alt-resize must retain their native behavior.
    if (!click || !ready() || click.revision !== revision || click.state !== state || event.type !== 'pointerup' || event.button !== 0 || state.drag.hasOccurred || state.hit.hasBeenDuplicated || state.resize.isResizing || state.boxSelection.hasOccurred) return
    picked.current = click.size
    message(`Picked size: ${Number(click.size.width.toFixed(1))} x ${Number(click.size.height.toFixed(1))} units. Select images and press Alt+R to fit.`)
  })
  const onKey = useEffectEvent((event: KeyboardEvent) => {
    if (!api || !event.altKey || event.code !== 'KeyR' || event.ctrlKey || event.metaKey || event.shiftKey || !ready() || boardShortcutBlocked(api, event.target) || !(event.target instanceof Node) || !container.current?.contains(event.target)) return
    const state = api.getAppState()
    if (state.viewModeEnabled || state.cursorButton === 'down' || state.croppingElementId) return
    event.preventDefault(); event.stopImmediatePropagation()
    if (event.repeat) return
    const size = picked.current
    if (!size) { message('Alt+click an image first to pick its displayed size.'); return }
    let count = 0
    const changed: ExcalidrawImageElement[] = []
    const elements = api.getSceneElementsIncludingDeleted().map(element => {
      if (element.type !== 'image' || element.isDeleted || element.locked || !state.selectedElementIds[element.id] || !validSize(element)) return element
      count++
      const factor = Math.min(size.width / element.width, size.height / element.height)
      if (Math.abs(factor - 1) < 1e-10) return element
      const width = element.width * factor, height = element.height * factor
      const image = newElementWith(element, { width, height, x: element.x + (element.width - width) / 2, y: element.y + (element.height - height) / 2 })
      changed.push(image)
      return image
    })
    if (changed.length) {
      // The SDK binding helper mutates arrows and their labels. Work on detached copies,
      // then capture image geometry and connections together as one undoable edit.
      const map = new Map(elements.map(element => [element.id, element])) as SceneElementsMap
      const dependents = new Set(changed.flatMap(image => image.boundElements?.map(bound => bound.id) || []))
      for (const id of [...dependents]) for (const bound of map.get(id)?.boundElements || []) if (bound.type === 'text') dependents.add(bound.id)
      for (const id of dependents) { const element = map.get(id); if (element) map.set(id, structuredClone(element)) }
      for (const image of changed) updateBoundElements({ ...image, isDeleted: false }, map, { newSize: image })
      api.updateScene({ elements: [...map.values()], captureUpdate: CaptureUpdateAction.IMMEDIATELY })
    }
    message(count ? `Fit ${count} image${count === 1 ? '' : 's'} to picked size. Original resolution unchanged.` : 'Select an unlocked image to fit to the picked size.')
  })
  useEffect(() => {
    if (!api) return
    const down = api.onPointerDown(onDown), up = api.onPointerUp(onUp)
    const cancel = () => { gesture.current = null }
    window.addEventListener('keydown', onKey, true)
    window.addEventListener('blur', cancel)
    window.addEventListener('pointercancel', cancel)
    return () => { down(); up(); cancel(); window.removeEventListener('keydown', onKey, true); window.removeEventListener('blur', cancel); window.removeEventListener('pointercancel', cancel) }
  }, [api])
}
