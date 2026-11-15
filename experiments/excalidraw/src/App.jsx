import { useEffect, useRef, useState } from 'react'
import { Excalidraw, CaptureUpdateAction, restoreElements, exportToBlob } from '@excalidraw/excalidraw'
import { importImages } from './importImages'
import { snapshotStore } from './snapshot'
import { Cube } from './Cube'
import { attachWheelZoom } from './wheelZoom'

const stock = new URLSearchParams(location.search).has('stock')
const options = { tools: { image: stock }, canvasActions: { loadScene: false, saveToActiveFile: false, export: false } }
const defaults = { elements: [], files: {}, appState: { theme: 'dark', viewBackgroundColor: '#ffffff' } }

export function App() {
  const [api, setApi] = useState(null), [initial, setInitial] = useState(null)
  const [message, setMessage] = useState('Loading disposable snapshot...'), [error, setError] = useState('')
  const [count, setCount] = useState(0)
  const [gridMode, setGridMode] = useState('off'), [gridSize, setGridSize] = useState(20)
  const input = useRef(null), importing = useRef(false), board = useRef(null)
  useEffect(() => {
    if (stock) { setInitial(defaults); setMessage('Stock importer'); return }
    snapshotStore().then(data => { setInitial(data || defaults); setMessage(data ? 'Snapshot loaded' : 'No saved snapshot') }).catch(e => setError(String(e)))
  }, [])
  const read = () => {
    const { scrollX, scrollY, zoom, theme, viewBackgroundColor } = api.getAppState()
    return { elements: api.getSceneElements(), files: api.getFiles(), appState: { scrollX, scrollY, zoom, theme, viewBackgroundColor } }
  }
  // Exposes only renderer editor APIs for this experiment's inspection, never native APIs.
  useEffect(() => { if (api) window.trial = { api, read, restoreElements, exportToBlob }; return () => { delete window.trial } }, [api])
  useEffect(() => {
    if (api && !stock) return attachWheelZoom(board.current, api)
  }, [api])
  useEffect(() => {
    if (!api || stock) return
    const syncGrid = (_x, _y, zoom) => {
      const size = gridMode === 'adaptive' ? 20 * 2 ** Math.round(Math.log2(1 / zoom.value)) : 20
      setGridSize(size)
      const state = api.getAppState()
      if (state.gridSize !== size || state.gridModeEnabled !== (gridMode !== 'off')) {
        api.updateScene({ appState: { gridSize: size, gridModeEnabled: gridMode !== 'off' }, captureUpdate: CaptureUpdateAction.NEVER })
      }
    }
    syncGrid(0, 0, api.getAppState().zoom)
    return api.onScrollChange(syncGrid)
  }, [api, gridMode])
  async function run(action) { setError(''); try { await action() } catch (e) { setError(String(e)) } }
  async function addImages(files, point) {
    if (importing.current) throw new Error('An import is already running. Wait before adding more files.')
    importing.current = true; setMessage('Importing originals...')
    try { await importImages(api, files, point); setMessage('Import complete; snapshot not saved') }
    finally { importing.current = false }
  }
  function addEmbed() {
    const [element] = restoreElements([{ type: 'embeddable', x: 100, y: 450, width: 320, height: 260, link: 'https://mura.invalid/cube' }], null)
    api.updateScene({ elements: [...api.getSceneElements(), element], captureUpdate: CaptureUpdateAction.IMMEDIATELY })
    api.scrollToContent(element, { animate: false })
  }
  async function copyOriginal() {
    const selected = api.getSceneElements().filter(e => api.getAppState().selectedElementIds[e.id])
    if (selected.length !== 1 || selected[0].type !== 'image') throw new Error('Select one PNG image first')
    const file = api.getFiles()[selected[0].fileId]
    if (file.mimeType !== 'image/png') throw new Error('Original clipboard probe supports PNG only')
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': fetch(file.dataURL).then(r => r.blob()) })])
    setMessage('Original PNG copied at source resolution')
  }
  return <div className="trial">
    <header><strong>Mura / Excalidraw trial</strong><span>{globalThis.__MURA_RENDERER_PATCH__ ? 'Patched renderer trial' : stock ? 'Stock 0.18.1' : 'Public-API adapter'}</span>
      <button disabled={!api || stock} onClick={() => input.current.click()}>Import originals</button>
      <input ref={input} type="file" hidden multiple accept="image/png,image/jpeg,image/webp" onChange={event => {
        const files = [...event.target.files]; event.target.value = ''; run(() => addImages(files))
      }} />
      <button disabled={!api || stock} onClick={() => run(addEmbed)}>Add 3D probe</button>
      <button disabled={!api} onClick={() => run(copyOriginal)}>Copy original PNG</button>
      <button disabled={!api || stock} onClick={() => run(async () => {
        if (importing.current) throw new Error('Wait for the image import to finish before saving')
        await snapshotStore(read()); setMessage('Snapshot saved')
      })}>Save trial snapshot</button>
    </header>
    <div className="notice"><span role="status">{message}</span> | {count} elements | Disposable data, explicit save only
      {!stock && <label> | Grid <select aria-label="Grid mode" value={gridMode} onChange={e => setGridMode(e.target.value)}>
        <option value="off">Off</option><option value="fixed">Fixed 20 units</option><option value="adaptive">Adaptive (custom)</option>
      </select> <span data-testid="grid-size">{gridSize} units</span></label>}
    </div>
    {error && <div role="alert" className="error">{error}</div>}
    <main ref={board} onDragOver={event => { if (!stock) event.preventDefault() }} onDropCapture={event => {
      if (stock || !api || !event.dataTransfer.files.length) return
      event.preventDefault(); event.stopPropagation()
      const point = { clientX: event.clientX, clientY: event.clientY }
      run(() => addImages([...event.dataTransfer.files], point))
    }} onPasteCapture={event => {
      if (stock || !api || !event.clipboardData.files.length) return
      event.preventDefault(); event.stopPropagation(); run(() => addImages([...event.clipboardData.files]))
    }}>
      {initial && <Excalidraw excalidrawAPI={setApi} initialData={initial} UIOptions={options} autoFocus
        onChange={elements => setCount(elements.filter(e => !e.isDeleted).length)}
        validateEmbeddable={url => url === 'https://mura.invalid/cube'}
        renderEmbeddable={element => element.link === 'https://mura.invalid/cube' ? <Cube /> : null} />}
    </main>
  </div>
}
