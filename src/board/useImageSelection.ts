import { useEffect, useEffectEvent, useRef, type RefObject } from 'react'
import { CaptureUpdateAction } from '@excalidraw/excalidraw'
import type { ExcalidrawImperativeAPI, PointerDownState } from '@excalidraw/excalidraw/types'
import { boardShortcutBlocked } from './boardShortcuts'

export function useImageSelection(api: ExcalidrawImperativeAPI | null, container: RefObject<HTMLElement | null>, revision: number, ready: () => boolean) {
  const gesture = useRef<{ pointerId: number; selected: Record<string, true>; revision: number; state?: PointerDownState; id?: string } | null>(null)
  const capture = useEffectEvent((event: PointerEvent) => {
    gesture.current = null
    if (!api || !ready() || event.button !== 0 || !event.isPrimary || !event.ctrlKey || event.altKey || event.metaKey || event.shiftKey || boardShortcutBlocked(api, event.target)) return
    const state = api.getAppState()
    if (state.activeTool.type !== 'selection' || state.viewModeEnabled || state.croppingElementId || state.editingLinearElement) return
    // The editor changes selection before its public pointer-down callback.
    gesture.current = { pointerId: event.pointerId, selected: { ...state.selectedElementIds }, revision }
  })
  const down = useEffectEvent<Parameters<ExcalidrawImperativeAPI['onPointerDown']>[0]>((_tool, state, event) => {
    const click = gesture.current, image = state.hit.element
    if (!click || click.pointerId !== event.pointerId || state.resize.isResizing || image?.type !== 'image' || image.locked) { gesture.current = null; return }
    click.state = state; click.id = image.id
  })
  const up = useEffectEvent<Parameters<ExcalidrawImperativeAPI['onPointerUp']>[0]>((_tool, state, event) => {
    const click = gesture.current
    if (!click || click.state !== state || !click.id || event.type !== 'pointerup' || event.button !== 0 || event.pointerId !== click.pointerId || state.drag.hasOccurred || state.resize.isResizing || state.boxSelection.hasOccurred || state.hit.hasBeenDuplicated) { gesture.current = null; return }
    // Pointer-up is emitted before the SDK finishes its own click selection.
    // Apply only completed clicks afterwards; leave drag/resize gestures native.
    queueMicrotask(() => finish(click))
  })
  const finish = useEffectEvent((click: NonNullable<typeof gesture.current>) => {
    if (gesture.current !== click) return
    gesture.current = null
    if (!api || !ready() || revision !== click.revision) return
    const image = api.getSceneElements().find(e => e.id === click.id)
    if (!image || image.locked) return
    const selected = { ...click.selected }
    if (selected[image.id]) delete selected[image.id]
    else {
      selected[image.id] = true
      // A frame and its contents must not be transformed simultaneously.
      if (image.frameId) delete selected[image.frameId]
    }
    api.updateScene({ appState: { selectedElementIds: selected, selectedGroupIds: {}, editingGroupId: null, selectedLinearElement: null }, captureUpdate: CaptureUpdateAction.NEVER })
  })
  useEffect(() => {
    const host = container.current
    if (!api || !host) return
    const stopDown = api.onPointerDown(down), stopUp = api.onPointerUp(up)
    const cancel = () => { gesture.current = null }
    host.addEventListener('pointerdown', capture, true)
    window.addEventListener('blur', cancel); window.addEventListener('pointercancel', cancel)
    return () => { stopDown(); stopUp(); cancel(); host.removeEventListener('pointerdown', capture, true); window.removeEventListener('blur', cancel); window.removeEventListener('pointercancel', cancel) }
  }, [api])
}
