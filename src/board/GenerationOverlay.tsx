import { useEffect, useRef, useState } from 'react'
import { CaptureUpdateAction, getSceneVersion, newElementWith, viewportCoordsToSceneCoords } from '@excalidraw/excalidraw'
import type { ExcalidrawElement } from '@excalidraw/excalidraw/element/types'
import type { ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types'
import type { GenerationJob } from '../shared/generation'
import { connectGeneration, isGenerator, isGenerationSource, protectGenerationConnections } from './generationElements'
import { generationResultGroups } from './generationLayout'
import { connectionTarget, isGenerationConnection } from './generationConnections'
import { GenerationWires } from './GenerationWires'
import type { TripoActions } from './tripo/useTripo'

export function GenerationOverlay({ api, jobs, busy, commandBusy, run, cancel, details, error, visitGenerator, tripo, tripoEnabled, generationEnabled }: {
  api: ExcalidrawImperativeAPI; jobs: GenerationJob[]; busy: boolean; commandBusy: boolean
  run: (id: string) => void; cancel: (job: GenerationJob) => void; details: () => void; error: (message: string) => void
  visitGenerator: (result: { generatorId: string; runId: string }) => void
  tripo: TripoActions; tripoEnabled: boolean; generationEnabled: boolean
}) {
  const layer = useRef<HTMLDivElement>(null), wire = useRef<SVGPathElement>(null)
  const [items, setItems] = useState<{ elements: readonly ExcalidrawElement[]; nodes: readonly ExcalidrawElement[]; sources: readonly ExcalidrawElement[]; groups: ReturnType<typeof generationResultGroups<ExcalidrawElement>> }>({ elements: [], nodes: [], sources: [], groups: [] })
  const dragging = useRef<readonly ExcalidrawElement[]>([]), [connecting, setConnecting] = useState(false)
  const dragStart = useRef({ x: 0, y: 0 })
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
  function end(clientX: number, clientY: number) {
    const sources = dragging.current; dragging.current = []; setConnecting(false)
    if (wire.current) wire.current.setAttribute('d', '')
    if (!sources.length || busy) return
    const point = viewportCoordsToSceneCoords({ clientX, clientY }, api.getAppState())
    const target = connectionTarget(api.getSceneElements(), 'end', point)
    if (!target) return
    try { for (const source of sources) connectGeneration(api, source.id, target.id) } catch (reason) { error(String(reason)) }
  }
  function handle(sources: readonly ExcalidrawElement[], x: number, y: number, label: string) {
    return <button className="generation-source" aria-label={label} title={sources.length > 1 ? `Drag all ${sources.length} images to a generation node` : 'Drag to a generation node'} disabled={busy}
      style={{ left: x - 9, top: y - 9 }}
      onPointerDown={event => { if (event.button !== 0) return; event.preventDefault(); event.stopPropagation(); event.currentTarget.focus(); const rect = event.currentTarget.getBoundingClientRect(); dragStart.current = viewportCoordsToSceneCoords({ clientX: rect.left + rect.width / 2, clientY: rect.top + rect.height / 2 }, api.getAppState()); dragging.current = sources; setConnecting(true); event.currentTarget.setPointerCapture(event.pointerId) }}
      onPointerMove={event => {
        if (!dragging.current.length || !wire.current) return
        const point = viewportCoordsToSceneCoords(event, api.getAppState())
        const start = dragStart.current
        wire.current.setAttribute('d', `M ${start.x} ${start.y} C ${start.x} ${start.y + 70}, ${point.x} ${point.y - 70}, ${point.x} ${point.y}`)
      }} onPointerUp={event => { if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId); end(event.clientX, event.clientY) }}
      onPointerCancel={() => { dragging.current = []; setConnecting(false); wire.current?.setAttribute('d', '') }}
      onKeyDown={event => { if (event.key === 'Escape') { dragging.current = []; setConnecting(false); wire.current?.setAttribute('d', '') } }}>+</button>
  }
  return <div className={`generation-overlay ${connecting ? 'connecting' : ''}`}>
    <div ref={layer} className="generation-scene">
      <GenerationWires api={api} elements={items.elements} busy={busy} error={error} />
      <svg className="generation-wire"><path ref={wire} /></svg>
      {items.groups.map(group => {
        const generator = items.nodes.find(node => node.id === group.generatorId)
        return <div key={group.id} className="generation-results" data-result-group={group.id} style={{ left: group.x, top: group.y, width: group.width, height: group.height }}>
          {generator && <svg className="generation-result-wire"><path d={`M ${generator.x + generator.width / 2 - group.x} ${generator.y + generator.height - group.y} Q ${group.width / 2} -24 ${group.width / 2} 0`} /></svg>}
          <div className="generation-results-heading"><button title="Select all result images" onClick={() => api.updateScene({ appState: { selectedElementIds: Object.fromEntries(group.images.map(image => [image.id, true])), selectedGroupIds: { [group.id]: true } }, captureUpdate: CaptureUpdateAction.NEVER })}>{group.images.length} {group.images.length === 1 ? 'image' : 'images'}</button>
            <span>All {group.images.length}</span><button disabled={busy} onClick={() => api.updateScene({ elements: api.getSceneElements().map(e => e.groupIds.includes(group.id) ? newElementWith(e, { groupIds: e.groupIds.filter(id => id !== group.id) }) : e), appState: { selectedGroupIds: {} }, captureUpdate: CaptureUpdateAction.IMMEDIATELY })}>Expand to board</button></div>
          {handle(group.images, group.width / 2, 20, `Connect all ${group.images.length} result images`)}
        </div>
      })}
      {items.nodes.map(node => {
        const job = jobs.find(j => j.generatorId === node.id), running = job?.status === 'running'
        const config = node.customData!.muraGenerator, usingTripo = config.provider === 'tripo'
        const tripoRun = tripo.runs.find(r => r.generatorId === node.id), tripoRunning = tripoRun?.status === 'running'
        const enabled = usingTripo ? tripoEnabled : generationEnabled
        const count = config.tripo?.count ?? 1
        return <div key={node.id} className="generation-node" data-generator-id={node.id}
          style={{ left: node.x, top: node.y, width: node.width, height: node.height, transform: `rotate(${node.angle}rad)` }}>
          {(!connectedNodes.has(node.id) || connecting) && <span className="generation-input" title="Drop text or image connections here" />}
          <button className="generation-title" disabled={busy} onClick={() => {
            api.updateScene({ appState: { selectedElementIds: { [node.id]: true } }, captureUpdate: CaptureUpdateAction.NEVER }); details()
          }} title="Edit generation settings"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2 15 9 22 12 15 15 12 22 9 15 2 12 9 9Z" /></svg><span>{config.provider === 'comfyui' && config.workflow?.name || 'Image generation'}</span></button>
          <span className="generation-provider">{usingTripo ? 'Tripo' : config.provider === 'comfyui' ? 'ComfyUI' : 'Codex'}</span>
          <div className="generation-node-bottom">
            {usingTripo ? <button disabled={commandBusy || !enabled || !tripoRunning && tripo.runs.some(r => r.status === 'running')}
              onClick={() => void (tripoRunning ? tripo.stop(tripoRun) : tripo.start(node.id))}>{tripoRunning ? 'Stop watching' : `Generate ${count}`}</button>
              : <button disabled={commandBusy || !enabled || !running && jobs.some(j => j.status === 'running')} onClick={() => running ? cancel(job) : run(node.id)}>{running ? 'Cancel' : 'Generate'}</button>}
          </div>
          {usingTripo ? <span className="generation-node-status" title={tripoRun?.message}>{!enabled ? 'Tool off' : tripoRun ? `${tripoRun.status} / ${tripoRun.outputs.length} images` : 'Connect text or images'}</span>
            : (!job || running || job.status === 'completed' || job.status === 'imported') && <span className="generation-node-status" title={job?.message}>{!enabled ? 'Tool off' : running ? job.progress === undefined ? job.message : `${Math.round(job.progress * 100)}%` : job ? `${job.outputs.length} images / ${job.status === 'imported' ? 'Done' : job.status}` : 'Connect text or images'}</span>}
          <span className="generation-output" />
          {usingTripo ? tripoRunning && <progress aria-label="Generation progress" max={100} value={tripoRun.attempts.at(-1)?.progress} /> : running && <progress aria-label="Generation progress" max={1} value={job.progress} />}
        </div>
      })}
      {items.sources.length === 1 && handle(items.sources, items.sources[0].x + items.sources[0].width / 2, items.sources[0].y + items.sources[0].height + 10, 'Drag generation connection')}
      {items.sources.length === 1 && items.sources[0].customData?.muraGenerationResult && <button className="generation-origin" aria-label="Jump to generator" title="Go to the producing generator. Alt+Left returns here." disabled={busy}
        style={{ left: items.sources[0].x, top: items.sources[0].y + items.sources[0].height + 4 }} onClick={() => visitGenerator(items.sources[0].customData!.muraGenerationResult)}>Generator</button>}
    </div>
  </div>
}
