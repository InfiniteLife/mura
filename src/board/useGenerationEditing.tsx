import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { CaptureUpdateAction, exportToClipboard, restoreElements, viewportCoordsToSceneCoords } from '@excalidraw/excalidraw'
import type { ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types'
import type { ExcalidrawElement } from '@excalidraw/excalidraw/element/types'
import { cloneSetup, hasGeneration, selectedSetup, itemAtPoint } from './generationEditing'
import { TreeMenu } from './TreeMenu'
import { boardShortcutBlocked } from './boardShortcuts'
import { makeImageStack, stackVersions, unstackImages } from './imageStackActions'
import { hasImageStack, withoutImageStack } from '../shared/imageStack'

export function useGenerationEditing(api: ExcalidrawImperativeAPI | null, container: RefObject<HTMLElement | null>, busy: boolean, editImage: (id: string) => void, visit: (result: { generatorId: string; runId: string }) => void, error: (message: string) => void, copyImages: () => void, revealStack: (id: string) => void, generationEnabled: boolean) {
  const [context, setContext] = useState<{ x: number; y: number; item?: ExcalidrawElement; target: HTMLElement } | null>(null)
  const nativeMenu = useRef(false)
  useLayoutEffect(() => { setContext(null) }, [generationEnabled])
  const selection = () => api ? selectedSetup(api.getSceneElements(), api.getAppState().selectedElementIds) : []
  const copy = async () => {
    if (!api) return
    try { await exportToClipboard({ type: 'json', elements: selection().map(withoutImageStack), files: api.getFiles() }) }
    catch (reason) { error(`Could not copy this selection: ${String(reason)}`) }
  }
  function insert(elements: readonly ExcalidrawElement[], offset: { x: number; y: number }) {
    if (!api || busy) return
    const copies = restoreElements(cloneSetup(elements, offset), null)
    api.updateScene({ elements: [...api.getSceneElementsIncludingDeleted(), ...copies], appState: {
      selectedElementIds: Object.fromEntries(copies.filter(e => !e.locked && !(e.type === 'text' && e.containerId)).map(e => [e.id, true])), selectedGroupIds: {},
    }, captureUpdate: CaptureUpdateAction.IMMEDIATELY })
  }
  const duplicate = () => insert(selection().map(withoutImageStack), { x: 20, y: 20 })
  const onMenu = useEffectEvent((event: MouseEvent) => {
    if (nativeMenu.current) { nativeMenu.current = false; return }
    if (!api || busy || boardShortcutBlocked(api, event.target) || !(event.target instanceof HTMLElement) || event.target.closest('button, [role=menu]')) return
    const point = viewportCoordsToSceneCoords(event, api.getAppState())
    const hit = itemAtPoint(api.getSceneElements(), point)
    if (hit?.customData?.muraMesh) return
    const item = hit && !hit.locked && (hit.type === 'image' || hasImageStack(hit)) ? hit : undefined
    const chosen = selection()
    if (!item && !chosen.some(hasImageStack) && (!generationEnabled || !hasGeneration(chosen) || hit && !api.getAppState().selectedElementIds[hit.id])) return
    event.preventDefault(); event.stopImmediatePropagation()
    if (item && !api.getAppState().selectedElementIds[item.id]) api.updateScene({ appState: { selectedElementIds: { [item.id]: true }, selectedGroupIds: {} }, captureUpdate: CaptureUpdateAction.NEVER })
    setContext({ x: event.clientX, y: event.clientY, item, target: event.target })
  })
  useEffect(() => {
    if (!api) return
    const board = container.current
    board?.addEventListener('contextmenu', onMenu, true)
    return () => { board?.removeEventListener('contextmenu', onMenu, true) }
  }, [api])
  const hit = context?.item, image = hit?.type === 'image' ? hit : undefined
  const result = image?.customData?.muraGenerationResult
  const chosen = context ? selection() : []
  const imagesOnly = chosen.length > 0 && chosen.every(e => e.type === 'image')
  const containsStack = chosen.some(hasImageStack)
  const stackAction = (action: () => void) => { if (!busy && api) try { action() } catch (reason) { error(String(reason)) } }
  return { menu: context && container.current && <TreeMenu x={context.x} y={context.y} label={image ? 'Image actions' : hit || !generationEnabled ? 'Stack actions' : 'Connected setup'} anchor={container.current.querySelector<HTMLElement>('.excalidraw') || container.current} close={() => setContext(null)} actions={[
    ...(imagesOnly ? [{ label: chosen.length === 1 ? 'Copy image' : 'Copy images as files', run: copyImages }] : []),
    ...(image && imagesOnly && chosen.every(e => !e.locked && !hasImageStack(e))
      ? [{ label: chosen.length === 1 ? 'Make stack' : 'Make stack with this cover', run: () => stackAction(() => makeImageStack(api!, [image.id, ...chosen.filter(e => e.id !== image.id).map(e => e.id)])) }] : []),
    ...(hit && stackVersions(hit).length ? [{ label: 'Show stack versions', run: () => revealStack(hit.id) }] : []),
    ...(hit && hasImageStack(hit) ? [{ label: hit.type === 'rectangle' ? 'Remove empty stack' : 'Unstack images', run: () => stackAction(() => unstackImages(api!, hit.id)) }] : []),
    ...(generationEnabled && image ? [{ label: 'Edit with AI', run: () => editImage(image.id) }] : []),
    ...(generationEnabled && result ? [{ label: 'Go to producing generator', run: () => visit(result) }] : []),
    ...(generationEnabled || containsStack && !imagesOnly ? [{ label: generationEnabled ? 'Copy connected setup' : 'Copy selection', run: () => void copy() }] : []),
    ...(generationEnabled || containsStack ? [{ label: generationEnabled ? 'Duplicate connected setup' : 'Duplicate selection', run: duplicate }] : []),
    ...(!containsStack ? [{ label: 'Drawing actions...', run: () => { nativeMenu.current = true; context.target.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: context.x, clientY: context.y, button: 2 })) } }] : []),
  ]} /> }
}
