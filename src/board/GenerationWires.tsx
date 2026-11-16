import { useEffect, useRef, useState } from 'react'
import { viewportCoordsToSceneCoords } from '@excalidraw/excalidraw'
import type { ExcalidrawElement } from '@excalidraw/excalidraw/element/types'
import type { ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types'
import { connectionPath, connectionTarget, generationConnections } from './generationConnections'
import { disconnectGeneration, reconnectGeneration } from './generationElements'
import { TreeMenu } from './TreeMenu'

export function GenerationWires({ api, elements, busy, error }: {
  api: ExcalidrawImperativeAPI; elements: readonly ExcalidrawElement[]; busy: boolean; error: (message: string) => void
}) {
  // The editor mutates items in place during drags; the parent gates renders by scene version.
  const connections = generationConnections(elements)
  const root = useRef<HTMLDivElement>(null), preview = useRef<SVGPathElement>(null), hits = useRef(new Map<string, SVGPathElement>())
  const [hover, setHover] = useState<string | null>(null), hovered = useRef<string | null>(null)
  const [menu, setMenu] = useState<{ id: string; x: number; y: number } | null>(null)
  const [dragged, setDragged] = useState<string | null>(null)
  const drag = useRef<{ id: string; end: 'start' | 'end'; fixed: { x: number; y: number } } | null>(null)
  const active = connections.find(c => c.id === (dragged || menu?.id || hover))
  const clearDrag = () => { drag.current = null; setDragged(null); preview.current?.setAttribute('d', '') }
  useEffect(() => {
    const board = root.current!.closest<HTMLElement>('.board-canvas')!
    // Read-only hit testing leaves native pan and selection gestures passing through wires.
    const hit = (event: MouseEvent) => {
      const state = api.getAppState()
      if (busy || state.viewModeEnabled || state.activeTool.type !== 'selection' || !(event.target instanceof HTMLCanvasElement)) return null
      const point = viewportCoordsToSceneCoords(event, state)
      for (const [id, path] of hits.current) if (path.isPointInStroke(new DOMPoint(point.x, point.y))) return id
      return null
    }
    const highlight = (id: string | null) => { if (hovered.current !== id) { hovered.current = id; setHover(id) } }
    const move = (event: PointerEvent) => {
      if (drag.current || menu || event.buttons || (event.target as Element).closest('.generation-endpoint')) return
      highlight(hit(event))
    }
    const context = (event: MouseEvent) => {
      const id = hit(event)
      if (!id) return
      event.preventDefault(); event.stopPropagation(); highlight(id); setMenu({ id, x: event.clientX, y: event.clientY })
    }
    const leave = () => { if (!drag.current && !menu) highlight(null) }
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && drag.current) { event.preventDefault(); event.stopImmediatePropagation(); clearDrag() }
    }
    board.addEventListener('pointermove', move, true); board.addEventListener('contextmenu', context, true); board.addEventListener('pointerleave', leave)
    window.addEventListener('keydown', escape, true)
    return () => {
      board.removeEventListener('pointermove', move, true); board.removeEventListener('contextmenu', context, true); board.removeEventListener('pointerleave', leave)
      window.removeEventListener('keydown', escape, true)
    }
  }, [api, busy, menu])
  return <div ref={root} className="generation-connections">
    <svg className="generation-connection-paths">
      {connections.map(c => <g key={c.id} className={`${active?.id === c.id ? 'highlighted' : ''} ${dragged === c.id ? 'rewiring' : ''}`}>
        <path data-generation-wire={c.id} d={connectionPath(c.start, c.end)} />
        <path className="generation-connection-hit" d={connectionPath(c.start, c.end)} ref={path => { if (path) hits.current.set(c.id, path); else hits.current.delete(c.id) }} />
        <path className="generation-connection-tip" d={`M ${c.end.x - 3} ${c.end.y - 7} L ${c.end.x} ${c.end.y} L ${c.end.x + 3} ${c.end.y - 7}`} />
      </g>)}
      {active && [active.source, active.target].map(item => <rect key={item.id} className="generation-connected-item" x={item.x - 4} y={item.y - 4} width={item.width + 8} height={item.height + 8} rx="6" transform={`rotate(${(item.angle || 0) * 180 / Math.PI} ${item.x + item.width / 2} ${item.y + item.height / 2})`} />)}
      <path ref={preview} className="generation-connection-preview" />
    </svg>
    {active && (['start', 'end'] as const).map(end => <button key={end} className="generation-source generation-endpoint"
      aria-label={end === 'start' ? 'Reconnect source' : 'Reconnect target'} title="Drag to reconnect; drop on empty space to disconnect" disabled={busy}
      style={{ left: active[end].x - 9, top: active[end].y - 9 }}
      onPointerDown={event => {
        if (event.button !== 0) return
        event.preventDefault(); event.stopPropagation(); event.currentTarget.focus(); event.currentTarget.setPointerCapture(event.pointerId)
        drag.current = { id: active.id, end, fixed: active[end === 'start' ? 'end' : 'start'] }; setDragged(active.id)
        preview.current?.setAttribute('d', connectionPath(active.start, active.end))
      }} onPointerMove={event => {
        const current = drag.current
        if (!current) return
        const point = viewportCoordsToSceneCoords(event, api.getAppState())
        preview.current?.setAttribute('d', current.end === 'start' ? connectionPath(point, current.fixed) : connectionPath(current.fixed, point))
      }} onPointerUp={event => {
        const current = drag.current; clearDrag()
        if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId)
        if (!current || busy) return
        try { reconnectGeneration(api, current.id, current.end, connectionTarget(api.getSceneElements(), current.end, viewportCoordsToSceneCoords(event, api.getAppState()))?.id) }
        catch (reason) { error(String(reason)) }
      }} onPointerCancel={clearDrag} />)}
    {menu && <TreeMenu x={menu.x} y={menu.y} label="Generation connection" anchor={root.current!.closest('.board-canvas')!.querySelector<HTMLElement>('.excalidraw')!}
      close={() => setMenu(null)} actions={[{ label: 'Disconnect', run: () => { if (!busy) disconnectGeneration(api, menu.id) } }]} />}
  </div>
}
