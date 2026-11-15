import { useEffect, useRef, useState } from 'react'
import { Excalidraw, CaptureUpdateAction, restoreElements, exportToBlob } from '@excalidraw/excalidraw'
import type { ExcalidrawImperativeAPI, ExcalidrawProps } from '@excalidraw/excalidraw/types'
import { importImages } from './importImages'
import { attachWheelZoom } from './wheelZoom'
import type { Snapshot } from './snapshot'
import { useProject } from './useProject'

declare const __MURA_EXCALIDRAW_REVISION__: string
declare global {
  interface Window { trial?: { api: ExcalidrawImperativeAPI; read: () => Snapshot; restoreElements: typeof restoreElements; exportToBlob: typeof exportToBlob; revision: string } }
}
const options: ExcalidrawProps['UIOptions'] = { tools: { image: false }, canvasActions: { loadScene: false, saveToActiveFile: false, export: false } }

export function Board() {
  const [api, setApi] = useState<ExcalidrawImperativeAPI | null>(null)
  const [count, setCount] = useState(0), [gridMode, setGridMode] = useState('off'), [gridSize, setGridSize] = useState(20)
  const input = useRef<HTMLInputElement>(null), container = useRef<HTMLElement>(null), importing = useRef(false)
  const workspace = useProject(() => importing.current)
  const { initial, message, error, setMessage, setError } = workspace
  const read = (): Snapshot => {
    const { scrollX, scrollY, zoom, theme, viewBackgroundColor } = api!.getAppState()
    return { elements: api!.getSceneElements(), files: api!.getFiles(), appState: { scrollX, scrollY, zoom, theme, viewBackgroundColor } }
  }
  useEffect(() => {
    if (api && new URLSearchParams(location.search).has('verify')) window.trial = { api, read, restoreElements, exportToBlob, revision: __MURA_EXCALIDRAW_REVISION__ }
    return () => { delete window.trial }
  }, [api])
  useEffect(() => { if (api) return attachWheelZoom(container.current!, api) }, [api])
  useEffect(() => {
    if (!api) return
    const syncGrid: Parameters<ExcalidrawImperativeAPI['onScrollChange']>[0] = (_x, _y, zoom) => {
      const size = gridMode === 'adaptive' ? 20 * 2 ** Math.round(Math.log2(1 / zoom.value)) : 20
      setGridSize(size)
      const state = api.getAppState()
      if (state.gridSize !== size || state.gridModeEnabled !== (gridMode !== 'off')) api.updateScene({
        appState: { gridSize: size, gridModeEnabled: gridMode !== 'off' }, captureUpdate: CaptureUpdateAction.NEVER,
      })
    }
    syncGrid(0, 0, api.getAppState().zoom)
    return api.onScrollChange(syncGrid)
  }, [api, gridMode])
  async function run(action: () => Promise<void>) { setError(''); try { await action() } catch (e) { setError(String(e)) } }
  async function addImages(files: File[], point?: { clientX: number; clientY: number }) {
    if (importing.current) throw new Error('Wait for the current image import to finish.')
    importing.current = true; setMessage('Importing originals...')
    try { await importImages(api!, files, point) }
    finally { importing.current = false }
  }
  async function copyOriginal() {
    const selected = api!.getSceneElements().filter(e => api!.getAppState().selectedElementIds[e.id])
    if (selected.length !== 1 || selected[0].type !== 'image') throw new Error('Select one PNG image first.')
    const file = selected[0].fileId && api!.getFiles()[selected[0].fileId]
    if (!file || file.mimeType !== 'image/png') throw new Error('Original clipboard copying currently supports PNG only.')
    const blob = await (await fetch(file.dataURL)).blob()
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })])
    setMessage('Original PNG copied at source resolution')
  }
  return <div className="workspace" data-engine="excalidraw">
    <header><h1>Mura</h1><span className="subtitle" title={workspace.project?.root}>{workspace.project?.project.name || 'Unsaved board'}</span>
      <button disabled={workspace.busy} onClick={() => void workspace.open()}>Open project</button>
      <button disabled={workspace.busy} onClick={() => void workspace.openOld()}>Open old snapshot</button>
      <button disabled={!api || workspace.busy} onClick={() => void workspace.saveAs()}>Save project as...</button>
      <button disabled={!api || workspace.busy} onClick={() => void workspace.save()}>Save</button>
      <button disabled={!api || workspace.busy} onClick={() => input.current!.click()}>Import originals</button>
      <input ref={input} type="file" hidden multiple accept="image/png,image/jpeg,image/webp" onChange={event => {
        const files = Array.from(event.target.files || []); event.target.value = ''; void run(() => addImages(files))
      }} />
      <button disabled={!api || workspace.busy} onClick={() => void run(copyOriginal)}>Copy original PNG</button>
    </header>
    <div className="notice"><span role="status">{message}</span> | {count} elements
      <label> | Grid <select aria-label="Grid mode" value={gridMode} onChange={event => setGridMode(event.target.value)}>
        <option value="off">Off</option><option value="fixed">Fixed 20 units</option><option value="adaptive">Adaptive</option>
      </select> <span data-testid="grid-size">{gridSize} units</span></label>
      <span className="storage">{workspace.project ? 'Autosave enabled | Ctrl+S to save now' : 'No project folder selected | Autosave off'}</span>
    </div>
    {error && <div role="alert" className="error">{error}</div>}
    {!initial && !workspace.busy && <button onClick={workspace.startBlank}>Start a blank unsaved board</button>}
    <main ref={container} onDragOver={event => event.preventDefault()} onDropCapture={event => {
      if (!api || !event.dataTransfer.files.length) return
      event.preventDefault(); event.stopPropagation()
      if (workspace.busy) return
      void run(() => addImages(Array.from(event.dataTransfer.files), { clientX: event.clientX, clientY: event.clientY }))
    }} onPasteCapture={event => {
      if (!api || !event.clipboardData.files.length) return
      event.preventDefault(); event.stopPropagation()
      if (!workspace.busy) void run(() => addImages(Array.from(event.clipboardData.files)))
    }}>
      {initial && <Excalidraw key={workspace.mount} excalidrawAPI={setApi} initialData={initial} UIOptions={options} autoFocus
        viewModeEnabled={workspace.busy}
        onPaste={async (_data, event) => {
          // Context-menu paste calls the SDK directly, without a DOM paste event.
          const files = Array.from(event?.clipboardData?.files || [])
          if (!files.length) return true
          if (workspace.busy) return false
          await run(() => addImages(files)); return false
        }}
        onChange={(elements, state, files) => { setCount(elements.filter(e => !e.isDeleted).length); workspace.changed(elements, state, files) }} validateEmbeddable={() => false} />}
    </main>
  </div>
}
