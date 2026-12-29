import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { getCommonBounds, viewportCoordsToSceneCoords } from '@excalidraw/excalidraw'
import type { ExcalidrawImperativeAPI, PointerDownState } from '@excalidraw/excalidraw/types'
import { isStackCard, type StackCard } from './imageStackVersions'
import { hasImageStack } from '../shared/imageStack'
import { itemAtPoint } from './generationEditing'
import { boardShortcutBlocked } from './boardShortcuts'
import { addToImageStack, stackVersions } from './imageStackActions'
import { isFingerScroll, wheelDistance } from './wheelEvents'

type Tray = { id: string; left: number; top: number; width: number; hot: boolean }
type Peek = { id: string; index: number; x: number; y: number }
type Drag = { state: PointerDownState; pointer: number; id: string; startX: number; startY: number; ids?: string[] }

function dropTarget(covers: readonly StackCard[], api: ExcalidrawImperativeAPI, clientX: number, clientY: number): Tray | null {
  const s = api.getAppState(), z = s.zoom.value, x = clientX - s.offsetLeft, y = clientY - s.offsetTop
  if (x < 0 || y < 0 || x > s.width || y > s.height) return null
  let nearest: Tray | null = null, distance = Infinity
  for (const cover of covers) {
    if (cover.locked || s.selectedElementIds[cover.id]) continue
    const [x1, y1, x2, y2] = getCommonBounds([cover])
    const l = (x1 + s.scrollX) * z, t = (y1 + s.scrollY) * z
    const r = (x2 + s.scrollX) * z, b = (y2 + s.scrollY) * z
    const width = Math.max(90, Math.min(180, r - l)), left = (r + l - width) / 2, top = t - Math.min(28, cover.width * .10 * z) - 35
    if (x < Math.min(l, left) - 16 || x > Math.max(r, left + width) + 16 || y < top - 14 || y > b + 12) continue
    const hot = x >= left && x <= left + width && y >= top && y <= top + 28
    const d = Math.hypot(x - left - width / 2, y - top - 14)
    if (hot || d < distance) { nearest = { id: cover.id, left, top, width, hot }; distance = d }
    if (hot) break
  }
  return nearest
}

export function useStackGestures(api: ExcalidrawImperativeAPI, host: HTMLElement, covers: readonly StackCard[], busy: boolean, error: (message: string) => void, toggle: (id: string) => void) {
  const drag = useRef<Drag | null>(null), [tray, setTray] = useState<Tray | null>(null), [peek, setPeek] = useState<Peek | null>(null)
  const wheelRemainder = useRef(0)
  const clickedStack = useRef<StackCard | null>(null)
  const down = useEffectEvent<Parameters<typeof api.onPointerDown>[0]>((tool, state, e) => {
    clickedStack.current = null; drag.current = null; setTray(null); setPeek(null)
    const hit = state.hit.element
    if (!covers.length || busy || tool.type !== 'selection' || state.resize.isResizing || e.button !== 0 || !e.isPrimary ||
      e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || hit?.type !== 'image' || hit.locked || hasImageStack(hit) ||
      api.getAppState().croppingElementId || boardShortcutBlocked(api, e.target)) return
    drag.current = { state, pointer: e.pointerId, id: hit.id, startX: e.clientX, startY: e.clientY }
  })
  const move = useEffectEvent((e: PointerEvent) => {
    const g = drag.current
    if (!g || busy || e.pointerId !== g.pointer || !(e.buttons & 1)) return
    if (Math.hypot(e.clientX - g.startX, e.clientY - g.startY) < 4 || !g.state.drag.hasOccurred || g.state.boxSelection.hasOccurred) return
    if (!g.ids) {
      const selected = api.getAppState().selectedElementIds
      const moving = api.getSceneElements().filter(item => selected[item.id])
      if (!selected[g.id] || moving.some(item => item.type !== 'image' || item.locked || item.customData?.muraMesh || hasImageStack(item))) { drag.current = null; return }
      g.ids = moving.map(item => item.id)
    }
    const next = dropTarget(covers, api, e.clientX, e.clientY)
    setTray(old => next && old && old.id === next.id && old.hot === next.hot && old.left === next.left && old.top === next.top && old.width === next.width ? old : next)
  })
  const up = useEffectEvent<Parameters<typeof api.onPointerUp>[0]>((tool, state, e) => {
    const hit = state.hit.element
    // Use the editor's actual hit, so a loose image overlapping the stack wins.
    clickedStack.current = e.type === 'pointerup' && e.button === 0 && tool.type === 'selection' &&
      !state.drag.hasOccurred && !state.resize.isResizing && !state.boxSelection.hasOccurred &&
      hit && isStackCard(hit) && !hit.locked ? hit : null
    const g = drag.current
    drag.current = null; setTray(null)
    if (!g || busy || e.type !== 'pointerup' || g.pointer !== e.pointerId || g.state !== state || !state.drag.hasOccurred ||
      state.resize.isResizing || state.boxSelection.hasOccurred || state.hit.hasBeenDuplicated) return
    const dest = dropTarget(covers, api, e.clientX, e.clientY)
    if (!dest?.hot) return
    const ids = g.ids
    if (!ids) return
    // The SDK completes its ordinary drag before this separate undoable stack edit.
    queueMicrotask(() => {
      if (!host.isConnected || !api.getSceneElements().some(el => el.id === dest.id)) return
      try { addToImageStack(api, dest.id, ids) } catch (reason) { error(String(reason)) }
    })
  })
  const doubleClick = useEffectEvent((e: MouseEvent) => {
    const hit = clickedStack.current
    clickedStack.current = null
    if (!hit || busy || e.button !== 0 || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey ||
      !(e.target instanceof Element) || !e.target.matches('canvas.interactive') ||
      api.getAppState().croppingElementId || boardShortcutBlocked(api, e.target)) return
    // Even empty and single-image stacks are cards, not text or crop targets.
    e.preventDefault(); e.stopPropagation()
    if (stackVersions(hit).length) toggle(hit.id)
  })
  const wheel = useEffectEvent((e: WheelEvent) => {
    if (!e.altKey || e.ctrlKey || e.shiftKey || e.metaKey || e.buttons || !e.deltaY || busy || !covers.length ||
      !(e.target instanceof Element) || !e.target.matches('canvas.interactive') || !host.contains(e.target) || boardShortcutBlocked(api, e.target)) return
    const state = api.getAppState()
    if (state.activeTool.type !== 'selection' || state.croppingElementId) return
    const point = viewportCoordsToSceneCoords(e, state), hit = itemAtPoint(api.getSceneElements(), point)
    if (hit?.type !== 'image' || !state.selectedElementIds[hit.id]) return
    const count = stackVersions(hit).length
    if (!count) return
    e.preventDefault(); e.stopImmediatePropagation()
    const dy = wheelDistance(e, state.height, isFingerScroll(e, false))
    if (Math.sign(dy) !== Math.sign(wheelRemainder.current)) wheelRemainder.current = 0
    wheelRemainder.current += dy
    if (Math.abs(wheelRemainder.current) < 24 && peek?.id === hit.id) return
    wheelRemainder.current = 0
    setPeek(old => ({ id: hit.id, index: ((old?.id === hit.id ? old.index : 0) + Math.sign(dy) + count + 1) % (count + 1), x: e.clientX, y: e.clientY }))
  })
  useEffect(() => {
    const clear = () => { drag.current = null; setTray(null); setPeek(null); wheelRemainder.current = 0 }
    const key = (e: KeyboardEvent) => { if (e.key === 'Alt' || e.key === 'Escape') clear() }
    const a = api.onPointerDown(down), b = api.onPointerUp(up)
    host.addEventListener('dblclick', doubleClick, true)
    window.addEventListener('pointermove', move); window.addEventListener('pointercancel', clear)
    window.addEventListener('wheel', wheel, { capture: true, passive: false })
    window.addEventListener('keyup', key); window.addEventListener('blur', clear)
    return () => { a(); b(); host.removeEventListener('dblclick', doubleClick, true); window.removeEventListener('pointermove', move); window.removeEventListener('pointercancel', clear); window.removeEventListener('wheel', wheel, true); window.removeEventListener('keyup', key); window.removeEventListener('blur', clear) }
  }, [api, host])
  return { tray: busy ? null : tray, peek: busy ? null : peek }
}
