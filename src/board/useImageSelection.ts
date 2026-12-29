import { useEffect, useEffectEvent, useRef, type RefObject } from 'react'
import { CaptureUpdateAction, getCommonBounds } from '@excalidraw/excalidraw'
import type { ExcalidrawImperativeAPI, PointerDownState } from '@excalidraw/excalidraw/types'
import { boardShortcutBlocked } from './boardShortcuts'
import { isMac } from './platform'

export function useImageSelection(api: ExcalidrawImperativeAPI | null, container: RefObject<HTMLElement | null>, revision: number, ready: () => boolean) {
  const anchor = useRef<{ id: string; revision: number; added: string[] } | null>(null)
  const gesture = useRef<{ pointerId: number; mode: 'anchor' | 'toggle' | 'range'; selected: Record<string, true>; revision: number; state?: PointerDownState; id?: string } | null>(null)
  const capture = useEffectEvent((event: PointerEvent) => {
    gesture.current = null
    // On a Mac, Cmd+click picks single images. Ctrl+click is the system's right-click there.
    const toggle = isMac ? event.metaKey : event.ctrlKey, other = isMac ? event.ctrlKey : event.metaKey
    if (!api || !ready() || event.button !== 0 || !event.isPrimary || event.altKey || other || (toggle && event.shiftKey) || boardShortcutBlocked(api, event.target)) return
    const state = api.getAppState()
    if (state.activeTool.type !== 'selection' || state.viewModeEnabled || state.croppingElementId || state.editingLinearElement) return
    // The editor changes selection before its public pointer-down callback.
    const mode = toggle ? 'toggle' : event.shiftKey ? 'range' : 'anchor'
    if (mode !== 'range') anchor.current = null
    gesture.current = { pointerId: event.pointerId, mode, selected: mode === 'anchor' ? {} : { ...state.selectedElementIds }, revision }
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
    if (!click.id) return
    if (click.mode === 'anchor') {
      anchor.current = { id: click.id, revision, added: [] }
      return
    }
    const elements = api.getSceneElements()
    const image = elements.find(e => e.id === click.id)
    if (image?.type !== 'image' || image.locked) return
    const selected = { ...click.selected }
    if (click.mode === 'range') {
      let from = anchor.current
      if (!from || from.revision !== revision || !selected[from.id]) {
        // An image can remain selected after a drag or a Ctrl-click removal.
        const ids = Object.keys(selected).filter(id => selected[id])
        from = ids.length === 1 && ids[0] !== image.id ? { id: ids[0], revision, added: [] } : null
      }
      const first = from && elements.find(e => e.id === from.id)
      if (!from || !first || first.type !== 'image' || first.locked) {
        // With no selected anchor, let the editor handle this first Shift-click.
        anchor.current = selected[image.id] ? null : { id: image.id, revision, added: [] }
        return
      }
      anchor.current = from
      // Adjust only the previous range; keep separately selected items.
      for (const id of from.added) delete selected[id]
      from.added = []
      const a = getCommonBounds([first]), b = getCommonBounds([image])
      const left = Math.min(a[0], b[0]), right = Math.max(a[2], b[2])
      const top = Math.min(a[1], b[1]), bottom = Math.max(a[3], b[3])
      const rowTop = Math.max(a[1], b[1]), rowBottom = Math.min(a[3], b[3])
      const rowHeight = rowBottom - rowTop
      const sameRow = rowHeight > 0 && rowHeight >= 0.6 * Math.min(a[3] - a[1], b[3] - b[1])
      const ax = (a[0] + a[2]) / 2, bx = (b[0] + b[2]) / 2
      for (const item of elements) {
        if (item.type !== 'image' || item.locked) continue
        if (item !== first && item !== image) {
          const [x1, y1, x2, y2] = getCommonBounds([item])
          const area = (x2 - x1) * (y2 - y1)
          const overlap = Math.max(0, Math.min(right, x2) - Math.max(left, x1)) * Math.max(0, Math.min(bottom, y2) - Math.max(top, y1))
          // Tall images can span the row even when little of their own area is inside it.
          const cx = (x1 + x2) / 2
          const inRow = sameRow && cx > Math.min(ax, bx) && cx < Math.max(ax, bx) &&
            Math.min(rowBottom, y2) - Math.max(rowTop, y1) >= 0.6 * Math.min(rowHeight, y2 - y1)
          if (area <= 0 || (!inRow && overlap < area * 0.6)) continue
        }
        if (!selected[item.id]) from.added.push(item.id)
        selected[item.id] = true
        if (item.frameId) delete selected[item.frameId]
      }
    } else if (selected[image.id]) delete selected[image.id]
    else {
      selected[image.id] = true
      anchor.current = { id: image.id, revision, added: [] }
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
