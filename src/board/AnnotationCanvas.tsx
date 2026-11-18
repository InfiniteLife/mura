import { memo, useEffectEvent, useLayoutEffect, useRef, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import type { ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types'
import type { AnnotationStroke } from '../shared/project'
import type { AnnotationControls } from './useAnnotationLayers'
import { boardShortcutBlocked } from './boardShortcuts'

const Stroke = memo(({ stroke }: { stroke: AnnotationStroke }) => stroke.points.length === 1
  ? <circle data-stroke={stroke.id} cx={stroke.points[0][0]} cy={stroke.points[0][1]} r={stroke.width / 2} fill={stroke.color} />
  : <polyline data-stroke={stroke.id} points={stroke.points.join(' ')} stroke={stroke.color} strokeWidth={stroke.width} />)

export function AnnotationCanvas({ api, host, model, busy, drawing }: {
  api: ExcalidrawImperativeAPI; host: HTMLElement; model: AnnotationControls; busy: boolean; drawing: RefObject<boolean>
}) {
  const group = useRef<SVGGElement>(null), draft = useRef<SVGPolylineElement>(null)
  const current = useEffectEvent(() => ({ assigned: model.penAssigned, active: model.active, busy }))
  const commit = useEffectEvent((layerId: string, stroke: AnnotationStroke, erased?: Set<SVGGeometryElement>) => {
    if (!erased) model.draw(layerId, stroke)
    else if (erased.size && model.active?.id === layerId) {
      const ids = new Set([...erased].map(shape => shape.dataset.stroke))
      model.edit(layerId, { strokes: model.active.strokes.filter(s => !ids.has(s.id)) })
    }
  })
  const undo = useEffectEvent((redo: boolean) => model.undo(redo))
  const target = host.querySelector('canvas.interactive')?.parentElement
  useLayoutEffect(() => {
    if (!target) return
    const sync = (x: number, y: number, z: { value: number }) => group.current?.setAttribute('transform', 'scale(' + z.value + ') translate(' + x + ' ' + y + ')')
    const state = api.getAppState(); sync(state.scrollX, state.scrollY, state.zoom)
    const stop = api.onScrollChange(sync)
    let space = false, gesture: { pointer: number; layer: string; stroke: AnnotationStroke; canvas: HTMLElement; erased?: Set<SVGGeometryElement> } | undefined
    const cancel = () => {
      const g = gesture; gesture = undefined; drawing.current = false
      g?.erased?.forEach(shape => shape.removeAttribute('visibility'))
      if (g?.canvas.hasPointerCapture(g.pointer)) g.canvas.releasePointerCapture(g.pointer)
      draft.current?.points.clear()
    }
    const blur = () => { space = false; cancel() }
    const key = (e: KeyboardEvent) => {
      if (e.code === 'Space') space = e.type === 'keydown'
      if (e.type !== 'keydown' || !(e.ctrlKey || e.metaKey) || e.altKey || !current().assigned || current().busy || !['freedraw', 'eraser'].includes(api.getAppState().activeTool.type) ||
        !host.contains(document.activeElement) || boardShortcutBlocked(api, e.target)) return
      if (e.code === 'KeyZ' || e.code === 'KeyY') {
        e.preventDefault(); e.stopImmediatePropagation(); cancel(); undo(e.shiftKey || e.code === 'KeyY')
      }
    }
    const append = (e: PointerEvent) => {
      if (!gesture || !draft.current) return
      const s = api.getAppState(), p: [number, number] = [Math.round(((e.clientX - s.offsetLeft) / s.zoom.value - s.scrollX) * 100) / 100,
        Math.round(((e.clientY - s.offsetTop) / s.zoom.value - s.scrollY) * 100) / 100]
      if (gesture.erased) {
        const pt = new DOMPoint(...p)
        for (const shape of group.current!.querySelectorAll<SVGGeometryElement>('[data-annotation-layer="' + CSS.escape(gesture.layer) + '"] [data-stroke]')) {
          if (gesture.erased.has(shape) || !(shape.isPointInStroke(pt) || shape.tagName === 'circle' && shape.isPointInFill(pt))) continue
          gesture.erased.add(shape); shape.setAttribute('visibility', 'hidden')
        }
        return
      }
      const points = gesture.stroke.points, last = points[points.length - 1]
      if (last?.[0] === p[0] && last[1] === p[1]) return
      points.push(p)
      const point = draft.current.ownerSVGElement!.createSVGPoint(); [point.x, point.y] = p
      draft.current.points.appendItem(point)
    }
    const pointer = (e: PointerEvent) => {
      if (e.type === 'pointerdown') {
        const { active: layer, assigned, busy } = current(), s = api.getAppState()
        if (gesture || !draft.current || !assigned || space || e.button !== 0 || !e.isPrimary || !['freedraw', 'eraser'].includes(s.activeTool.type) ||
          !(e.target instanceof HTMLElement && e.target.matches('canvas.interactive')) || boardShortcutBlocked(api, null)) return
        if (busy || !layer) { e.preventDefault(); e.stopImmediatePropagation(); return }
        const color = /^#[0-9a-f]{6}$/i.test(s.currentItemStrokeColor) ? s.currentItemStrokeColor : '#1e1e1e'
        const stroke: AnnotationStroke = { id: crypto.randomUUID(), color, width: s.currentItemStrokeWidth * 2, points: [] }
        gesture = { pointer: e.pointerId, layer: layer.id, stroke, canvas: e.target, erased: s.activeTool.type === 'eraser' ? new Set() : undefined }
        drawing.current = true
        host.querySelector<HTMLElement>('.excalidraw')?.focus({ preventScroll: true })
        e.target.setPointerCapture(e.pointerId)
        draft.current.setAttribute('stroke', color); draft.current.setAttribute('stroke-width', String(stroke.width))
      }
      if (!gesture || gesture.pointer !== e.pointerId) return
      e.preventDefault(); e.stopImmediatePropagation()
      if (e.type === 'pointercancel' || e.type === 'lostpointercapture') { cancel(); return }
      for (const sample of e.getCoalescedEvents?.() || []) append(sample)
      append(e)
      if (e.type === 'pointerup') { const g = gesture; cancel(); commit(g.layer, g.stroke, g.erased) }
    }
    const events = ['pointerdown', 'pointermove', 'pointerup', 'pointercancel', 'lostpointercapture'] as const
    events.forEach(type => host.addEventListener(type, pointer, true))
    window.addEventListener('keydown', key, true); window.addEventListener('keyup', key, true); window.addEventListener('blur', blur)
    return () => {
      stop(); cancel(); events.forEach(type => host.removeEventListener(type, pointer, true))
      window.removeEventListener('keydown', key, true); window.removeEventListener('keyup', key, true); window.removeEventListener('blur', blur)
    }
  }, [api, host, target])
  return target && createPortal(<svg className="annotation-canvas" aria-hidden="true">
    <g ref={group} fill="none" strokeLinecap="round" strokeLinejoin="round">
      {model.layers.map(l => !l.hidden && <g key={l.id} data-annotation-layer={l.id}>{l.strokes.map(s => <Stroke key={s.id} stroke={s} />)}</g>)}
      <polyline ref={draft} />
    </g>
  </svg>, target)
}
