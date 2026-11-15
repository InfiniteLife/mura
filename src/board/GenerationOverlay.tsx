import { useEffect, useRef, useState } from 'react'
import { CaptureUpdateAction, viewportCoordsToSceneCoords } from '@excalidraw/excalidraw'
import type { ExcalidrawElement } from '@excalidraw/excalidraw/element/types'
import type { ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types'
import type { GenerationJob } from '../shared/generation'
import { connectGeneration, isGenerator, isGenerationSource } from './generationElements'

export function GenerationOverlay({ api, jobs, busy, run, cancel, details, error }: {
  api: ExcalidrawImperativeAPI; jobs: GenerationJob[]; busy: boolean
  run: (id: string) => void; cancel: (job: GenerationJob) => void; details: () => void; error: (message: string) => void
}) {
  const layer = useRef<HTMLDivElement>(null), wire = useRef<SVGPathElement>(null)
  const [items, setItems] = useState<{ nodes: readonly ExcalidrawElement[]; source?: ExcalidrawElement }>({ nodes: [] })
  const dragging = useRef<ExcalidrawElement | null>(null), [connecting, setConnecting] = useState(false)
  useEffect(() => {
    let key = ''
    const sync: Parameters<ExcalidrawImperativeAPI['onChange']>[0] = (elements, state) => {
      // Camera changes update one transform, not React state or image data.
      if (layer.current) layer.current.style.transform = `translate(${state.scrollX * state.zoom.value}px, ${state.scrollY * state.zoom.value}px) scale(${state.zoom.value})`
      const nodes = elements.filter(e => !e.isDeleted && isGenerator(e))
      const selected = elements.filter(e => !e.isDeleted && state.selectedElementIds[e.id] && isGenerationSource(e))
      const source = selected.length === 1 ? selected[0] : undefined
      const next = JSON.stringify([...nodes.map(e => [e.id, e.version, e.versionNonce]), source && [source.id, source.version, source.versionNonce]])
      if (next !== key) { key = next; setItems({ nodes, source }) }
    }
    sync(api.getSceneElements(), api.getAppState(), api.getFiles())
    return api.onChange(sync)
  }, [api])
  function end(clientX: number, clientY: number) {
    const source = dragging.current; dragging.current = null; setConnecting(false)
    if (wire.current) wire.current.setAttribute('d', '')
    if (!source || busy) return
    const point = viewportCoordsToSceneCoords({ clientX, clientY }, api.getAppState())
    const target = [...api.getSceneElements()].reverse().find(e => isGenerator(e) && point.x >= e.x - 20 && point.x <= e.x + e.width + 20 && point.y >= e.y - 20 && point.y <= e.y + e.height + 20)
    if (!target) return
    try { connectGeneration(api, source.id, target.id) } catch (reason) { error(String(reason)) }
  }
  return <div className={`generation-overlay ${connecting ? 'connecting' : ''}`}>
    <div ref={layer} className="generation-scene">
      <svg className="generation-wire"><path ref={wire} /></svg>
      {items.nodes.map(node => {
        const job = jobs.find(j => j.generatorId === node.id), running = job?.status === 'running'
        return <div key={node.id} className="generation-node" data-generator-id={node.id}
          style={{ left: node.x, top: node.y, width: node.width, height: node.height, transform: `rotate(${node.angle}rad)` }}>
          <span className="generation-input" title="Drop a connection here" />
          <button className="generation-title" disabled={busy} onClick={() => {
            api.updateScene({ appState: { selectedElementIds: { [node.id]: true } }, captureUpdate: CaptureUpdateAction.NEVER }); details()
          }}>IMAGE GENERATION <span>{node.customData!.muraGenerator.provider === 'comfyui' ? 'ComfyUI' : 'Codex'}</span></button>
          <div className="generation-node-bottom">
            <span className={job?.error ? 'generation-failure' : ''} title={job?.error || job?.message}>{job?.error ? 'Needs attention' : job?.message || 'Connect text or images'}</span>
            <button disabled={busy || !running && jobs.some(j => j.status === 'running')} onClick={() => running ? cancel(job) : run(node.id)}>{running ? 'Cancel' : 'Generate'}</button>
          </div>
          {running && <progress aria-label="Generation progress" max={1} value={job.progress} />}
        </div>
      })}
      {items.source && <button className="generation-source" aria-label="Drag generation connection" title="Drag to a generation node" disabled={busy}
        style={{ left: items.source.x + items.source.width + 6, top: items.source.y + items.source.height / 2 - 11 }}
        onPointerDown={event => { if (event.button !== 0) return; event.preventDefault(); event.stopPropagation(); dragging.current = items.source!; setConnecting(true); event.currentTarget.setPointerCapture(event.pointerId) }}
        onPointerMove={event => {
          const source = dragging.current
          if (!source || !wire.current) return
          const point = viewportCoordsToSceneCoords(event, api.getAppState()), x = source.x + source.width + 17, y = source.y + source.height / 2
          wire.current.setAttribute('d', `M ${x} ${y} C ${x + 70} ${y}, ${point.x - 70} ${point.y}, ${point.x} ${point.y}`)
        }} onPointerUp={event => { if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId); end(event.clientX, event.clientY) }}
        onPointerCancel={() => { dragging.current = null; setConnecting(false); wire.current?.setAttribute('d', '') }}
        onKeyDown={event => { if (event.key === 'Escape') { dragging.current = null; setConnecting(false); wire.current?.setAttribute('d', '') } }}>+</button>}
    </div>
  </div>
}
