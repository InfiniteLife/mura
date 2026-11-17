import { useEffect, useEffectEvent, useRef, useState, type RefObject } from 'react'
import { CaptureUpdateAction, exportToClipboard, restoreElements, viewportCoordsToSceneCoords } from '@excalidraw/excalidraw'
import type { ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types'
import type { ExcalidrawElement } from '@excalidraw/excalidraw/element/types'
import { cloneSetup, hasGeneration, selectedSetup, itemAtPoint } from './generationEditing'
import { TreeMenu } from './TreeMenu'
import { boardShortcutBlocked } from './boardShortcuts'

export function useGenerationEditing(api: ExcalidrawImperativeAPI | null, container: RefObject<HTMLElement | null>, busy: boolean, editImage: (id: string) => void, visit: (result: { generatorId: string; runId: string }) => void, error: (message: string) => void, copyImages: () => void) {
  const [context, setContext] = useState<{ x: number; y: number; image?: ExcalidrawElement; target: HTMLElement } | null>(null)
  const nativeMenu = useRef(false)
  const selection = () => api ? selectedSetup(api.getSceneElements(), api.getAppState().selectedElementIds) : []
  const copy = async () => {
    if (!api) return
    try { await exportToClipboard({ type: 'json', elements: selection(), files: api.getFiles() }) }
    catch (reason) { error(`Could not copy this setup: ${String(reason)}`) }
  }
  function insert(elements: readonly ExcalidrawElement[], offset: { x: number; y: number }) {
    if (!api || busy) return
    const copies = restoreElements(cloneSetup(elements, offset), null)
    api.updateScene({ elements: [...api.getSceneElementsIncludingDeleted(), ...copies], appState: {
      selectedElementIds: Object.fromEntries(copies.filter(e => !e.locked && !(e.type === 'text' && e.containerId)).map(e => [e.id, true])), selectedGroupIds: {},
    }, captureUpdate: CaptureUpdateAction.IMMEDIATELY })
  }
  const duplicate = () => insert(selection(), { x: 20, y: 20 })
  const onMenu = useEffectEvent((event: MouseEvent) => {
    if (nativeMenu.current) { nativeMenu.current = false; return }
    if (!api || busy || boardShortcutBlocked(api, event.target) || !(event.target instanceof HTMLElement) || event.target.closest('button, [role=menu]')) return
    const point = viewportCoordsToSceneCoords(event, api.getAppState())
    const hit = itemAtPoint(api.getSceneElements(), point), image = hit?.type === 'image' && !hit.locked ? hit : undefined
    if (!image && (!hasGeneration(selection()) || hit && !api.getAppState().selectedElementIds[hit.id])) return
    event.preventDefault(); event.stopImmediatePropagation()
    if (image && !api.getAppState().selectedElementIds[image.id]) api.updateScene({ appState: { selectedElementIds: { [image.id]: true }, selectedGroupIds: {} }, captureUpdate: CaptureUpdateAction.NEVER })
    setContext({ x: event.clientX, y: event.clientY, image, target: event.target })
  })
  useEffect(() => {
    if (!api) return
    const board = container.current
    board?.addEventListener('contextmenu', onMenu, true)
    return () => { board?.removeEventListener('contextmenu', onMenu, true) }
  }, [api])
  const result = context?.image?.customData?.muraGenerationResult
  const images = context ? selection().filter(element => element.type === 'image') : []
  return { menu: context && container.current && <TreeMenu x={context.x} y={context.y} label={context.image ? 'Image actions' : 'Connected setup'} anchor={container.current.querySelector<HTMLElement>('.excalidraw') || container.current} close={() => setContext(null)} actions={[
    ...(images.length && images.length === selection().length ? [{ label: images.length === 1 ? 'Copy image' : 'Copy images as files', run: copyImages }] : []),
    ...(context.image ? [{ label: 'Edit with AI', run: () => editImage(context.image!.id) }] : []),
    ...(result ? [{ label: 'Go to producing generator', run: () => visit(result) }] : []),
    { label: 'Copy connected setup', run: () => void copy() }, { label: 'Duplicate connected setup', run: duplicate },
    { label: 'Drawing actions...', run: () => { nativeMenu.current = true; context.target.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: context.x, clientY: context.y, button: 2 })) } },
  ]} /> }
}
