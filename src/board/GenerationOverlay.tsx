import { useCallback, useEffect, useRef, useState } from 'react'
import { CaptureUpdateAction, getSceneVersion, newElementWith, viewportCoordsToSceneCoords } from '@excalidraw/excalidraw'
import type { ExcalidrawElement } from '@excalidraw/excalidraw/element/types'
import type { ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types'
import type { GenerationJob } from '../shared/generation'
import { connectGeneration, isGenerator, isGenerationSource, protectGenerationConnections } from './generationElements'
import { generationResultGroups } from './generationLayout'
import { connectionPath, connectionTarget, isGenerationConnection } from './generationConnections'
import { GenerationWires } from './GenerationWires'
import { ImageConnectionMenu, type ImageConnectionDrop } from './ImageConnectionMenu'
import type { TripoActions } from './tripo/useTripo'
import { keyNames } from './platform'

const images = (n: number) => `${n} ${n === 1 ? 'image' : 'images'}`

export function GenerationOverlay({ api, jobs, busy, commandBusy, run, cancel, details, error, visitGenerator, tripo, tripoEnabled, generationEnabled }: {
  api: ExcalidrawImperativeAPI; jobs: GenerationJob[]; busy: boolean; commandBusy: boolean
  run: (id: string) => void; cancel: (job: GenerationJob) => void; details: () => void; error: (message: string) => void
  visitGenerator: (result: { generatorId: string; runId: string }) => void
  tripo: TripoActions; tripoEnabled: boolean; generationEnabled: boolean
}) {
  const layer = useRef<HTMLDivElement>(null), wire = useRef<SVGPathElement>(null)
  const [items, setItems] = useState<{ elements: readonly ExcalidrawElement[]; nodes: readonly ExcalidrawElement[]; sources: readonly ExcalidrawElement[]; groups: ReturnType<typeof generationResultGroups<ExcalidrawElement>> }>({ elements: [], nodes: [], sources: [], groups: [] })
  const dragging = useRef<ImageConnectionDrop | null>(null), [connecting, setConnecting] = useState(false)
  const [menu, setMenu] = useState<(ImageConnectionDrop & { path: string }) | null>(null)
  const closeMenu = useCallback(() => setMenu(null), [])
  useEffect(() => { if (busy) closeMenu() }, [busy, closeMenu])
  const connectedNodes = new Set(items.elements.filter(e => !e.isDeleted && isGenerationConnection(e) && e.type === 'arrow').map(e => e.type === 'arrow' ? e.endBinding?.elementId : undefined))
  useEffect(() => {
    let key = ''
    const sync: Parameters<ExcalidrawImperativeAPI['onChange']>[0] = (elements, state) => {
      // Camera changes update one transform, not React state or image data.
      if (layer.current) layer.current.style.transform = `translate(${state.scrollX * state.zoom.value}px, ${state.scrollY * state.zoom.value}px) scale(${state.zoom.value})`
      layer.current?.style.setProperty('--wire-zoom', String(state.zoom.value))
      const next = `${getSceneVersion(elements)}:${Object.keys(state.selectedElementIds).filter(id => state.selectedElementIds[id]).join(',')}`
      if (next === key) return
      key = next
      const protectedElements = protectGenerationConnections(elements)
      const selectedWires = new Set(elements.filter(e => isGenerationConnection(e) && state.selectedElementIds[e.id]).map(e => e.id))
      if (protectedElements || selectedWires.size) {
        api.updateScene({ elements: protectedElements || elements, appState: selectedWires.size ? { selectedElementIds: Object.fromEntries(Object.entries(state.selectedElementIds).filter(([id]) => !selectedWires.has(id))) } : undefined, captureUpdate: CaptureUpdateAction.NEVER })
        return
      }
      setItems({ elements, nodes: elements.filter(e => !e.isDeleted && isGenerator(e)),
        sources: elements.filter(e => !e.isDeleted && state.selectedElementIds[e.id] && isGenerationSource(e)), groups: generationResultGroups(elements) })
    }
    sync(api.getSceneElements(), api.getAppState(), api.getFiles())
    return api.onChange(sync)
  }, [api])
  function clearDrag() {
    dragging.current = null; setConnecting(false)
    wire.current?.setAttribute('d', '')
  }
  function end(clientX: number, clientY: number) {
    const start = dragging.current
    clearDrag()
    if (!start || busy || api.getAppState().viewModeEnabled || Math.hypot(clientX - start.clientX, clientY - start.clientY) < 4) return
    const { sources } = start
    const point = viewportCoordsToSceneCoords({ clientX, clientY }, api.getAppState())
    const target = connectionTarget(api.getSceneElements(), 'end', point)
    if (!target) {
      // Pointer capture also delivers releases over toolbars and outside the board.
      const hit = document.elementFromPoint(clientX, clientY)
      if (hit instanceof HTMLCanvasElement && layer.current?.closest('.board-canvas')?.contains(hit) &&
          sources.every(s => s.type === 'image' && isGenerationSource(s) && !s.customData?.muraPdf)) {
        setMenu({ sources, point, clientX, clientY, path: connectionPath(start.point, point) })
      }
      return
    }
    try { for (const source of sources) connectGeneration(api, source.id, target.id) } catch (reason) { error(String(reason)) }
  }
  function handle(sources: readonly ExcalidrawElement[], x: number, y: number, label: string) {
    return <button className="generation-source" aria-label={label} title={sources[0].type === 'image' ? 'Drag to a generation node or drop on the board to create one' : 'Drag to a generation node'} disabled={busy}
      style={{ left: x - 9, top: y - 9 }}
      onPointerDown={event => {
        if (event.button !== 0 || !event.isPrimary) return
        event.preventDefault(); event.stopPropagation(); event.currentTarget.focus()
        const rect = event.currentTarget.getBoundingClientRect()
        const point = viewportCoordsToSceneCoords({ clientX: rect.left + rect.width / 2, clientY: rect.top + rect.height / 2 }, api.getAppState())
        dragging.current = { sources, point, clientX: event.clientX, clientY: event.clientY }
        setConnecting(true); event.currentTarget.setPointerCapture(event.pointerId)
      }}
      onPointerMove={event => {
        if (!dragging.current || !event.currentTarget.hasPointerCapture(event.pointerId)) return
        const point = viewportCoordsToSceneCoords(event, api.getAppState())
        wire.current?.setAttribute('d', connectionPath(dragging.current.point, point))
      }} onPointerUp={event => { if (event.currentTarget.hasPointerCapture(event.pointerId)) end(event.clientX, event.clientY) }}
      onPointerCancel={clearDrag} onLostPointerCapture={() => { if (dragging.current) clearDrag() }}
      onKeyDown={event => { if (event.key === 'Escape') clearDrag() }}>+</button>
  }
  return <div className={`generation-overlay ${connecting ? 'connecting' : ''}`}>
    <div ref={layer} className="generation-scene">
      <GenerationWires api={api} elements={items.elements} busy={busy} error={error} />
      <svg className="generation-wire"><path ref={wire} d={menu?.path ?? ''} /></svg>
      {items.groups.map(group => {
        const generator = items.nodes.find(node => node.id === group.generatorId)
        return <div key={group.id} className="generation-results" data-result-group={group.id} style={{ left: group.x, top: group.y, width: group.width, height: group.height }}>
          {generator && <svg className="generation-result-wire"><path d={`M ${generator.x + generator.width / 2 - group.x} ${generator.y + generator.height - group.y} Q ${group.width / 2} -24 ${group.width / 2} 0`} /></svg>}
          <div className="generation-results-heading"><button title="Select all result images" onClick={() => api.updateScene({ appState: { selectedElementIds: Object.fromEntries(group.images.map(image => [image.id, true])), selectedGroupIds: { [group.id]: true } }, captureUpdate: CaptureUpdateAction.NEVER })}>{images(group.images.length)}</button>
            <div>{group.images.length > 1 && <span>All {group.images.length}</span>}<button aria-label="Expand to board" title="Expand to board" disabled={busy} onClick={() => api.updateScene({ elements: api.getSceneElements().map(e => e.groupIds.includes(group.id) ? newElementWith(e, { groupIds: e.groupIds.filter(id => id !== group.id) }) : e), appState: { selectedGroupIds: {} }, captureUpdate: CaptureUpdateAction.IMMEDIATELY })}>{group.width < 240 ? 'Expand' : 'Expand to board'}</button></div></div>
          {handle(group.images, group.width / 2, 20, group.images.length === 1 ? 'Connect the result image' : `Connect all ${group.images.length} result images`)}
        </div>
      })}
      {items.nodes.map(node => {
        const job = jobs.find(j => j.generatorId === node.id), running = job?.status === 'running'
        const config = node.customData!.muraGenerator, usingTripo = config.provider === 'tripo'
        const tripoRun = tripo.runs.find(r => r.generatorId === node.id), tripoRunning = tripoRun?.status === 'running'
        const enabled = usingTripo ? tripoEnabled : generationEnabled
        const count = config.tripo?.count ?? 1
        const hint = connectedNodes.has(node.id) ? '' : 'Connect text or images'
        const status = !enabled ? 'Tool off'
          : usingTripo ? tripoRun ? `${tripoRun.status} / ${images(tripoRun.outputs.length)}` : hint
          : running ? job.progress === undefined ? job.message : `${Math.round(job.progress * 100)}%`
          : !job ? hint : job.status === 'completed' || job.status === 'imported' ? `${images(job.outputs.length)} / ${job.status === 'imported' ? 'Done' : job.status}` : ''
        const openDetails = () => {
          api.updateScene({ appState: { selectedElementIds: { [node.id]: true } }, captureUpdate: CaptureUpdateAction.NEVER }); details()
        }
        return <div key={node.id} className="generation-node" data-generator-id={node.id}
          style={{ left: node.x, top: node.y, width: node.width, height: node.height, transform: `rotate(${node.angle}rad)` }}>
          {(!connectedNodes.has(node.id) || connecting) && <span className="generation-input" title="Drop text or image connections here" />}
          <button className="generation-title" disabled={busy} onClick={openDetails} title="Edit generation settings"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2 15 9 22 12 15 15 12 22 9 15 2 12 9 9Z" /></svg><span>{config.provider === 'comfyui' && config.workflow?.name || 'Image generation'}</span></button>
          <span className="generation-provider">{usingTripo ? 'Tripo API' : config.provider === 'comfyui' ? 'ComfyUI' : 'Codex'}</span>
          <div className="generation-node-bottom">
            {usingTripo && enabled && !tripoRunning && !tripo.apiReady ? <button disabled={busy} onClick={openDetails} title="See Studio MCP options and prompt-edit providers">Options</button>
              : usingTripo ? <button disabled={commandBusy || !enabled || !tripoRunning && tripo.runs.some(r => r.status === 'running')}
              onClick={() => void (tripoRunning ? tripo.stop(tripoRun) : tripo.start(node.id))}>{tripoRunning ? 'Stop watching' : `Generate ${count}`}</button>
              : <button disabled={commandBusy || !enabled || !running && jobs.some(j => j.status === 'running')} onClick={() => running ? cancel(job) : run(node.id)}>{running ? 'Cancel' : 'Generate'}</button>}
          </div>
          {status && <span className="generation-node-status" title={usingTripo ? tripoRun?.message : job?.message}>{status}</span>}
          <span className="generation-output" />
          {usingTripo ? tripoRunning && <progress aria-label="Generation progress" max={100} value={tripoRun.attempts.at(-1)?.progress} /> : running && <progress aria-label="Generation progress" max={1} value={job.progress} />}
        </div>
      })}
      {items.sources.length === 1 && handle(items.sources, items.sources[0].x + items.sources[0].width / 2, items.sources[0].y + items.sources[0].height + 10, 'Drag generation connection')}
      {items.sources.length === 1 && items.sources[0].customData?.muraGenerationResult && <button className="generation-origin" aria-label="Jump to generator" title={keyNames('Go to the producing generator. Alt+Left returns here.')} disabled={busy}
        style={{ left: items.sources[0].x, top: items.sources[0].y + items.sources[0].height + 4 }} onClick={() => visitGenerator(items.sources[0].customData!.muraGenerationResult)}>Generator</button>}
    </div>
    {menu && !busy && <ImageConnectionMenu api={api} drop={menu} anchor={layer.current!.closest('.board-canvas')!.querySelector<HTMLElement>('.excalidraw')!}
      close={closeMenu} details={details} error={error} generationEnabled={generationEnabled} tripoEnabled={tripoEnabled} />}
  </div>
}
