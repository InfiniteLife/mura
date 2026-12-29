import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Excalidraw, CaptureUpdateAction, convertToExcalidrawElements, restoreAppState, restoreElements, exportToBlob, exportToClipboard, newElementWith, viewportCoordsToSceneCoords } from '@excalidraw/excalidraw'
import type { ExcalidrawImperativeAPI, ExcalidrawProps } from '@excalidraw/excalidraw/types'
import { importImages } from './importImages'
import { attachWheelZoom } from './wheelZoom'
import type { Snapshot } from './snapshot'
import { useProject } from './useProject'
import { useBoardFeed } from './useBoardFeed'
import { useBoardMcp } from './mcp/useBoardMcp'
import { sharingLabels } from '../shared/agentAccess'
import { Icon } from './Icon'
import { ProjectSidebar } from './ProjectSidebar'
import { ItemDetails } from './ItemDetails'
import { BoardTabs } from './BoardTabs'
import { WorkbenchSettingsDialog } from './WorkbenchSettingsDialog'
import { GenerationSettingsDialog } from './GenerationSettingsDialog'
import type { GenerationProvider } from '../shared/generation'
import { imageGenerationEnabled, tripoEnabled, type ToolSettings } from '../shared/toolSettings'
import { tripoNode, tripoMarker } from '../shared/tripo'
import { addTripoNode } from './tripo/elements'
import { useTripo } from './tripo/useTripo'
import { TripoPanel, TripoHistory } from './tripo/TripoPanel'
import { TripoInputShelf } from './tripo/TripoInputs'
import { TripoOverlay } from './tripo/TripoOverlay'
import './tripo/tripo.css'
import { addNote, boardItemCount, editCalloutOnDoubleClick, followCalloutText, realignCallout } from './notes'
import type { ExcalidrawElement } from '@excalidraw/excalidraw/element/types'
import { addGenerator, isGenerator } from './generationElements'
import { defaultTripoConfig } from '../shared/tripoCatalog'
import { useGeneration } from './useGeneration'
import { GenerationOverlay } from './GenerationOverlay'
import { InactiveGenerationNodes } from './InactiveGenerationNodes'
import { ComfyEditorToolbar } from './ComfyEditorToolbar'
import { GenerationPanel } from './GenerationPanel'
import { StudioTitleBar } from './StudioTitleBar'
import { GenerationActivity } from './GenerationActivity'
import { useGenerationNavigation } from './useGenerationNavigation'
import { useGenerationEditing } from './useGenerationEditing'
import { itemAtPoint, lastEditingConfig, selectedSetup } from './generationEditing'
import { useImageSizePicker } from './useImageSizePicker'
import { useImageSelection } from './useImageSelection'
import { useBoardPaste } from './useBoardPaste'
import { ImageStacks } from './ImageStacks'
import { makeImageStack, stackVersions } from './imageStackActions'
import { withoutImageStack } from '../shared/imageStack'
import { copyImage, readImageScene } from './imageClipboard'
import { originalBlob, portableOriginal } from './originalImages'
import { boardShortcutBlocked } from './boardShortcuts'
import { isMac, keyNames } from './platform'
import { Notifications } from './Notifications'
import './generation.css'
import { LayersPanel } from './LayersPanel'
import { AnnotationCanvas } from './AnnotationCanvas'
import { useAnnotationLayers } from './useAnnotationLayers'
import './layers.css'
import { MeshBoard, type MeshBoardHandle } from './mesh/MeshBoard'
import { meshCard } from '../shared/mesh'
import { safePastedMesh } from './mesh/meshElements'
import { pdfCard, pdfHashes, type PdfCard } from '../shared/pdf'
import { PdfTab } from './pdf/PdfTab'
import { insertPdf } from './pdf/pdfElements'
import { TreeMenu } from './TreeMenu'

declare const __MURA_EXCALIDRAW_REVISION__: string
declare global {
  interface Window { trial?: { api: ExcalidrawImperativeAPI; read: () => Snapshot; restoreElements: typeof restoreElements; exportToBlob: typeof exportToBlob; revision: string } }
}
const options: ExcalidrawProps['UIOptions'] = { tools: { image: false }, canvasActions: { loadScene: false, saveToActiveFile: false, export: false, toggleTheme: false } }

function ZoomReadout({ api }: { api: ExcalidrawImperativeAPI | null }) {
  const [percent, setPercent] = useState(100)
  useLayoutEffect(() => {
    if (!api) return
    const update = (value: number) => setPercent(value < 0.1 ? Math.round(value * 1000) / 10 : Math.round(value * 100))
    update(api.getAppState().zoom.value)
    return api.onScrollChange((_x, _y, zoom) => update(zoom.value))
  }, [api])
  return <span className="zoom-value">{percent}%</span>
}

export function Board() {
  const [api, setApi] = useState<ExcalidrawImperativeAPI | null>(null)
  const [count, setCount] = useState(0), [gridMode, setGridMode] = useState(() => {
    const saved = localStorage.getItem('mura-grid-mode'); return saved && ['off', 'fixed', 'adaptive'].includes(saved) ? saved : 'adaptive'
  }), [gridSize, setGridSize] = useState(20)
  const lastGridMode = useRef(localStorage.getItem('mura-last-grid-mode') === 'fixed' ? 'fixed' : 'adaptive')
  const [objectSnap, setObjectSnap] = useState(() => localStorage.getItem('mura-object-snap') === 'true')
  const [autoFitImports, setAutoFitImports] = useState(() => localStorage.getItem('mura-auto-fit-imports') === 'true')
  const [details, setDetails] = useState(() => localStorage.getItem('mura-details') === 'true'), [selected, setSelected] = useState<readonly ExcalidrawElement[]>([])
  const selectionKey = useRef('')
  const input = useRef<HTMLInputElement>(null), container = useRef<HTMLElement>(null), importing = useRef(false), copyingImages = useRef(false)
  const writingTools = useRef(false)
  const drawing = useRef(false)
  const meshes = useRef<MeshBoardHandle>(null)
  const importingPdf = useRef<File | null>(null)
  const [importMenu, setImportMenu] = useState<HTMLButtonElement | null>(null)
  const [pdfTabs, setPdfTabs] = useState<PdfCard[]>([]), [pdfId, setPdfId] = useState<string | null>(null)
  const [meshDetails, setMeshDetails] = useState<HTMLDivElement | null>(null)
  const syncScene = useRef<() => void>(() => {})
  const workspace = useProject(() => importing.current || drawing.current || writingTools.current, () => syncScene.current())
  const layers = useAnnotationLayers(api, workspace)
  const [panel, setPanel] = useState<'Details' | 'Layers'>(() => localStorage.getItem('mura-panel') === 'Layers' ? 'Layers' : 'Details')
  const [settingsOpen, setSettingsOpen] = useState<false | 'Tools' | 'Agents'>(false)
  const [connections, setConnections] = useState<GenerationProvider | null>(null)
  const lastConnection = useRef<GenerationProvider>('comfyui')
  const [toolSettings, setToolSettings] = useState<ToolSettings | null>(null), [toolWarning, setToolWarning] = useState('')
  const [toolRead, retryToolRead] = useState(0)
  const [toolChange, setToolChange] = useState<'saving' | 'disabling' | null>(null)
  const generationEnabled = !!toolSettings && imageGenerationEnabled(toolSettings)
  const generationActive = generationEnabled && toolChange !== 'disabling'
  const tripoOn=!!toolSettings && tripoEnabled(toolSettings)
  const imageNodesEnabled = generationEnabled || tripoOn
  const imageNodesActive = imageNodesEnabled && toolChange !== 'disabling'
  const tripo=useTripo(api,workspace,importing,tripoOn,!!connections)
  const [tripoHistory,setTripoHistory]=useState(false)
  const tripoDialog=useRef<HTMLDialogElement>(null)
  useEffect(()=>{ if(tripoHistory && tripoOn) tripoDialog.current?.showModal() },[tripoHistory,tripoOn])
  useEffect(() => {
    let alive = true
    void window.desktop.getToolSettings().then(({ settings, warning }) => {
      if (alive) { setToolSettings(settings); setToolWarning(warning || '') }
    }).catch(reason => {
      if (alive) setToolWarning(`Could not read tool settings. Image generation stays off; reopen Settings to retry. ${String(reason)}`)
    })
    return () => { alive = false }
  }, [toolRead])
  const generation = useGeneration(api, workspace, importing, generationActive)
  const boardJobs = generation.jobs.filter(job => job.boardId === workspace.project?.boardId)
  const waiting = generation.jobs.find(job => job.status === 'completed')
  const [unloadingModels, setUnloadingModels] = useState(false)
  const [openingComfy, setOpeningComfy] = useState(false)
  const [comfyTab, setComfyTab] = useState<'closed' | 'active' | 'background'>('closed')
  const header = useRef<HTMLElement>(null)
  const comfyActive = generationEnabled && comfyTab === 'active'
  const showComfyEditor = comfyActive && !settingsOpen && !connections
  const pdfActive = comfyActive ? null : pdfId
  const pdfOwner = workspace.project?.root ?? 'draft:' + workspace.mount
  useLayoutEffect(() => { setPdfTabs([]); setPdfId(null); setImportMenu(null) }, [pdfOwner])
  const [focusGenerator, setFocusGenerator] = useState<string | null>(null)
  const [promptFocus, setPromptFocus] = useState<string | null>(null)
  const [nameFocus, setNameFocus] = useState<string | null>(null)
  const applied = useRef({ mount: 0, revision: 0 })
  const [revealStack, setRevealStack] = useState<string[] | null>(null)
  const navigation = useGenerationNavigation(api, workspace, generation, importing, () => !pdfActive && !comfyActive && applied.current.mount === workspace.mount && applied.current.revision === workspace.revision, setRevealStack, generationActive)
  // Switching the editor into view mode clears its selection. Background result imports
  // must serialize with project/generation commands, not suspend editing.
  const boardBusy = workspace.busy || navigation.busy
  const commandBusy = boardBusy || generation.pending || tripo.pending
  const { initial, message, error, setMessage, setError } = workspace
  useEffect(() => {
    if (!generationEnabled) return
    return window.desktop.onComfyEditorState(failure => {
      // Don't cover another Mura dialog if a slow server finishes opening behind it.
      const otherDialog = document.querySelector('dialog[open]:not(.comfy-settings), [aria-modal=true][role=dialog]:not(.excalidraw *)')
      setComfyTab(failure ? 'closed' : otherDialog ? 'background' : 'active')
      if (failure) setError(failure)
    })
  }, [generationEnabled, setError])
  useLayoutEffect(() => {
    if (!showComfyEditor || !header.current) return
    const show = () => void window.desktop.showComfyEditor(header.current!.getBoundingClientRect().bottom).catch(e => setError(String(e)))
    const observer = new ResizeObserver(show)
    observer.observe(header.current); show()
    return () => { observer.disconnect(); void window.desktop.showComfyEditor(null).catch(e => setError(String(e))) }
  }, [showComfyEditor, setError])
  const leaveComfy = () => setComfyTab(current => current === 'active' ? 'background' : current)
  const editing = useGenerationEditing(api, container, boardBusy, editImage, navigation.visitGenerator, setError, () => void run(copySelectedImages), id => setRevealStack([id]), imageNodesActive)
  const pickedSize = useImageSizePicker(api, container, workspace.revision, () => !boardBusy && !importing.current && applied.current.mount === workspace.mount && applied.current.revision === workspace.revision && workspace.isCurrent(workspace.revision), setMessage)
  useBoardPaste(api, container)
  useImageSelection(api, container, workspace.revision, () => !boardBusy && !importing.current && applied.current.mount === workspace.mount && applied.current.revision === workspace.revision && workspace.isCurrent(workspace.revision))
  function editImage(id: string) {
    if (!api || boardBusy || !imageNodesActive) return
    try {
      const remembered = lastEditingConfig()
      const config = !generationActive && remembered.provider !== 'tripo'
        ? { version: 1 as const, provider: 'tripo' as const, prompt: '', tripo: defaultTripoConfig('image-to-image') } : remembered
      const node = addGenerator(api, config, [id], id)
      toggleDetails(true); setFocusGenerator(node); setPromptFocus(node)
    } catch (error) { setError(String(error)) }
  }
  const activeBoard = initial ? workspace.project?.project.boards.find(b => b.id === workspace.project?.boardId) : undefined
  const mcp = useBoardMcp(api, workspace, importing, () => !commandBusy && !pdfActive && !comfyActive &&
    !layers.penAssigned && applied.current.mount === workspace.mount && applied.current.revision === workspace.revision)
  useBoardFeed(api, activeBoard ? workspace.project?.token : undefined,
    () => workspace.canAppend() && applied.current.mount === workspace.mount &&
      applied.current.revision === workspace.revision, workspace.setError)
  useEffect(() => { if (!initial) { setApi(null); setSelected([]); selectionKey.current = ''; setCount(0) } }, [initial])
  const initialState = useMemo(() => {
    const { scrollX, scrollY, zoom, theme, viewBackgroundColor } = restoreAppState(initial?.appState, null)
    return { scrollX, scrollY, zoom, theme, viewBackgroundColor, gridModeEnabled: gridMode !== 'off', objectsSnapModeEnabled: objectSnap,
      gridSize: gridMode === 'adaptive' ? 20 * 2 ** Math.round(Math.log2(1 / zoom.value)) : 20 }
  }, [initial, gridMode, objectSnap])
  const projectImageBudget = useMemo(() => workspace.imageBudgetForViewport(),
    [workspace.mount, workspace.revision, workspace.cacheSettings.imageMemoryMiB])
  useLayoutEffect(() => {
    if (!api || !initial || applied.current.mount !== workspace.mount || applied.current.revision === workspace.revision) return
    // Reset history and selection, but retain the SDK's decoded images. Ignore transitional onChange events.
    applied.current.revision = 0
    const resetOptions = { resetLoadingState: false, projectImageBudget }
    api.resetScene(resetOptions)
    api.updateScene({ elements: restoreElements(initial.elements, null), appState: initialState, captureUpdate: CaptureUpdateAction.NEVER })
    api.addFiles(Object.values(initial.files))
    applied.current.revision = workspace.revision
    selectionKey.current = ''; setSelected([])
  }, [api, initial, workspace.mount, workspace.revision])
  useLayoutEffect(() => {
    // A native close or board switch can arrive before the SDK delivers its next onChange.
    syncScene.current = () => {
      if (api && applied.current.mount === workspace.mount && applied.current.revision === workspace.revision)
        workspace.changed(workspace.revision, api.getSceneElements(), api.getAppState(), api.getFiles())
    }
    return () => { syncScene.current = () => {} }
  }, [api, workspace.mount, workspace.revision])
  function toggleDetails(value = !details, tab: typeof panel = 'Details') {
    setDetails(value); localStorage.setItem('mura-details', String(value))
    if (value) { setPanel(tab); localStorage.setItem('mura-panel', tab) }
  }
  useEffect(() => { if (selected.length === 1 && (isGenerator(selected[0]) || tripoNode(selected[0]))) toggleDetails(true) }, [selected.length === 1 ? selected[0].id : null])
  useEffect(() => {
    if (!api || !focusGenerator || !imageNodesActive) return
    let focused = false
    const focus = () => {
      if (focused || !container.current || Math.abs(api.getAppState().width - container.current.clientWidth) > 1) return
      focused = true
      const elements = api.getSceneElements(), sources = new Set(elements.filter(e => e.type === 'arrow' && e.customData?.muraLink === 'generation' && e.endBinding?.elementId === focusGenerator).map(e => e.type === 'arrow' ? e.startBinding?.elementId : null))
      api.scrollToContent(elements.filter(e => e.id === focusGenerator || sources.has(e.id)), { fitToViewport: true, viewportZoomFactor: 0.75, maxZoom: 1 })
      setFocusGenerator(null)
    }
    const unsubscribe = api.onChange(focus)
    api.refresh(); focus()
    return unsubscribe
  }, [api, focusGenerator, details, imageNodesActive])
  useEffect(() => {
    localStorage.setItem('mura-grid-mode', gridMode)
    if (gridMode !== 'off') { lastGridMode.current = gridMode; localStorage.setItem('mura-last-grid-mode', gridMode) }
  }, [gridMode])
  useEffect(() => { localStorage.setItem('mura-object-snap', String(objectSnap)) }, [objectSnap])
  useEffect(() => { localStorage.setItem('mura-auto-fit-imports', String(autoFitImports)) }, [autoFitImports])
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
    if (!api || !container.current) return
    // The SDK can measure the new bounds before switching its toolbar layout.
    // Refresh after resizing settles so it doesn't wait for a canvas edit.
    let timer: number
    const observer = new ResizeObserver(() => {
      clearTimeout(timer)
      timer = window.setTimeout(() => api.refresh(), 100)
    })
    observer.observe(container.current)
    return () => { observer.disconnect(); clearTimeout(timer) }
  }, [api])
  useEffect(() => { if (api) return followCalloutText(api) }, [api, workspace.revision])
  useEffect(() => {
    if (!api) return
    const syncGrid: Parameters<ExcalidrawImperativeAPI['onScrollChange']>[0] = (_x, _y, zoom) => {
      const size = gridMode === 'adaptive' ? 20 * 2 ** Math.round(Math.log2(1 / zoom.value)) : 20
      setGridSize(size)
      const state = api.getAppState()
      if (state.gridSize !== size || state.gridModeEnabled !== (gridMode !== 'off') || state.objectsSnapModeEnabled !== objectSnap) api.updateScene({
        appState: { gridSize: size, gridModeEnabled: gridMode !== 'off', objectsSnapModeEnabled: objectSnap }, captureUpdate: CaptureUpdateAction.NEVER,
      })
    }
    syncGrid(0, 0, api.getAppState().zoom)
    return api.onScrollChange(syncGrid)
  }, [api, gridMode, objectSnap])
  async function run(action: () => Promise<void>) { setError(''); try { await action() } catch (e) { setError(String(e)) } }
  function openSettings() {
    if (!toolSettings && toolWarning) retryToolRead(value => value + 1)
    setSettingsOpen('Tools')
  }
  function openConnections() {
    const last = lastConnection.current
    const available = last === 'tripo' ? tripoOn : generationEnabled
    setConnections(available ? last : generationEnabled ? 'comfyui' : 'tripo')
  }
  async function saveTools(value: ToolSettings) {
    if (!toolSettings || writingTools.current) return false
    const disabling = generationEnabled && !imageGenerationEnabled(value)
    if (disabling && (openingComfy || comfyTab !== 'closed')) {
      setError('Close the ComfyUI tab before turning off image generation. Closing the tab keeps the server running.')
      return false
    }
    if (disabling && generation.jobs.some(job => job.status === 'running')) {
      setError('Wait for the active generation to finish or cancel it before turning off image generation.')
      return false
    }
    if (disabling && (importing.current || generation.pending || navigation.busy || unloadingModels)) {
      setError('Wait for the current operation to finish before turning off image generation.')
      return false
    }
    // A completed job can try to import while the preference is being written.
    if (disabling) importing.current = true
    writingTools.current = true; setToolChange(disabling ? 'disabling' : 'saving')
    try {
      const saved = await window.desktop.setToolSettings(value)
      setToolSettings(saved); setToolWarning('')
      if (!imageGenerationEnabled(saved)) { setFocusGenerator(null); setPromptFocus(null) }
      return true
    } catch (reason) { setError(String(reason)); return false }
    finally {
      if (disabling) importing.current = false
      writingTools.current = false; setToolChange(null)
    }
  }
  function focusBoard() { container.current?.querySelector<HTMLElement>('.excalidraw')?.focus({ preventScroll: true }) }
  function fitBoard() {
    if (!api) return
    let x = Infinity, y = Infinity, right = -Infinity, bottom = -Infinity
    for (const layer of layers.layers) if (!layer.hidden) for (const stroke of layer.strokes) {
      const r = stroke.width / 2
      for (const [px, py] of stroke.points) { x = Math.min(x, px - r); y = Math.min(y, py - r); right = Math.max(right, px + r); bottom = Math.max(bottom, py + r) }
    }
    const elements = Number.isFinite(x) ? [...api.getSceneElements(), ...convertToExcalidrawElements([
      { type: 'rectangle', x, y, width: right - x, height: bottom - y },
    ])] : undefined
    api.scrollToContent(elements, { fitToViewport: true, viewportZoomFactor: 0.75 })
  }
  function importOriginals(files: File[], point?: { clientX: number; clientY: number }) {
    return importImages(api!, files, point, autoFitImports ? pickedSize.current : null)
  }
  async function addImages(files: File[], point?: { clientX: number; clientY: number }) {
    if (importing.current) throw new Error('Wait for the current image import to finish.')
    importing.current = true; setMessage('Importing originals...')
    try { await importOriginals(files, point) }
    finally { importing.current = false }
  }
  async function preparePastedElements<T extends ExcalidrawElement>(elements: readonly T[]) {
    for (const hash of pdfHashes(elements)) {
      try { await window.desktop.pdf.check(workspace.project?.token ?? null, hash) }
      catch (error) { throw new Error('Could not paste a PDF card. Import its original into this project first. ' + String(error)) }
    }
    if (!elements.some(meshCard)) return elements.map(withoutImageStack)
    const index = workspace.project ? await window.desktop.mesh.index(workspace.project.token) : undefined
    return elements.map(e => withoutImageStack(safePastedMesh(e, index)))
  }
  async function addPdf(file: File, point?: { clientX: number; clientY: number }) {
    const pending = importingPdf.current
    if (pending) {
      if (pending.name === file.name && pending.size === file.size && pending.lastModified === file.lastModified) {
        setMessage(`Still importing "${pending.name}". No second copy was added.`); return
      }
      throw new Error(`"${file.name}" was not added. Try again after "${pending.name}" finishes importing.`)
    }
    if (!api || importing.current || boardBusy || !workspace.isCurrent(workspace.revision)) throw new Error(`The board is busy. "${file.name}" was not added; drop it again when the board is ready.`)
    importing.current = true; importingPdf.current = file; setMessage(`Importing "${file.name}"...`)
    try { await insertPdf(api, workspace.project?.token ?? null, file, () => workspace.isCurrent(workspace.revision), point); setMessage('PDF added') }
    catch (error) { setMessage('PDF was not added'); throw error }
    finally { importingPdf.current = null; importing.current = false }
  }
  function openPdf(card: PdfCard) {
    setPdfTabs(current => current.some(t => t.hash === card.hash) ? current : [...current, card])
    leaveComfy(); setPdfId(card.hash)
  }
  function chooseImport(pdf = false) {
    if (!input.current) return
    input.current.accept = pdf ? 'application/pdf,.pdf' : 'image/png,image/jpeg,image/webp'
    input.current.multiple = !pdf
    input.current.click()
  }
  async function copyOriginal() {
    if (copyingImages.current) { setMessage('Still copying images. Wait for copying to finish before copying again.'); return }
    const selected = api!.getSceneElements().filter(e => api!.getAppState().selectedElementIds[e.id])
    if (selected.length !== 1 || selected[0].type !== 'image') throw new Error('Select one PNG image first.')
    const file = selected[0].fileId && api!.getFiles()[selected[0].fileId]
    if (!file || file.mimeType !== 'image/png') throw new Error('Original clipboard copying currently supports PNG only.')
    copyingImages.current = true
    try {
      const blob = await originalBlob(file)
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })])
      setMessage('Original PNG copied at source resolution')
    } finally { copyingImages.current = false }
  }
  async function copySelectedImages() {
    if (!api || boardBusy) return
    if (copyingImages.current) { setMessage('Still copying images. Wait for copying to finish before copying again.'); return }
    const selected = api.getSceneElements().filter(element => api.getAppState().selectedElementIds[element.id])
    if (!selected.length || !selected.every(element => element.type === 'image')) return
    copyingImages.current = true
    try {
      const files = Object.fromEntries(selected.map(image => {
        const file = image.fileId && api.getFiles()[image.fileId]
        if (!file) throw new Error('A selected original image is unavailable. Reopen the board before copying.')
        return [file.id, file]
      }))
      if (selected.length > 1) {
        setMessage(`Copying ${selected.length} image files...`)
        for (const [id, file] of Object.entries(files)) files[id] = await portableOriginal(file)
        await window.desktop.copyImageFiles({ elements: selected, files })
        setMessage(`Copied ${selected.length} separate original image files`)
      } else {
        await copyImage(selected[0], files[selected[0].fileId!]); setMessage('Image copied at original resolution')
      }
    } finally { copyingImages.current = false }
  }
  async function copyFileLocation(format: 'uri' | 'path') {
    if (!api || boardBusy || importing.current) return
    const items = api.getSceneElements().filter(item => api.getAppState().selectedElementIds[item.id])
    const item = items.length === 1 ? items[0] : undefined
    if (item?.type !== 'image') throw new Error('Select one image, mesh or PDF card to copy its file location.')
    if (!workspace.project) throw new Error('Save this board to a project folder before copying a file location.')
    if (copyingImages.current) throw new Error('Wait for the current copy to finish.')
    const mesh = meshCard(item), pdf = pdfCard(item), id = pdf?.hash ?? mesh?.sourceId ?? item.fileId
    if (!id) throw new Error('The selected item has no source file.')
    copyingImages.current = true
    try {
      await window.desktop.copyFileLocation(workspace.project.token, pdf ? 'pdf' : mesh ? 'mesh' : 'image', id, format)
      setMessage(format === 'uri' ? 'File URI copied' : 'File path copied')
    } finally { copyingImages.current = false }
  }
  function renameImage(id: string, name: string, restoreFocus = true) {
    if (!api || workspace.busy) return false
    const value = name.trim(), elements = api.getSceneElements()
    const image = elements.find(element => element.id === id && element.type === 'image')
    if (!image || !value || value.length > 255) return false
    if (image.customData?.name !== value) api.updateScene({
      elements: elements.map(element => element.id === id ? newElementWith(element, { customData: { ...element.customData, name: value } }) : element),
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    })
    // The SDK handles undo only while its editor has keyboard focus.
    if (restoreFocus) focusBoard()
    return true
  }
  const selectedTripo=selected.length===1 ? tripoMarker(selected[0]) : undefined
  const selectedPdf = selected.length === 1 ? pdfCard(selected[0]) : undefined
  return <div className={'workspace' + (comfyActive ? ' comfy-active' : '')} data-engine="excalidraw">
    <header className="app-header" ref={header}>
      <StudioTitleBar workspace={workspace} ready={!!api} generationEnabled={generationEnabled} tripoEnabled={tripoOn} settings={openSettings} connections={openConnections}>
        <BoardTabs key={workspace.project?.root ?? 'draft'} document={workspace.project} ids={workspace.openBoards} activeId={activeBoard?.id ?? null} draft={!workspace.project && !!initial}
          busy={commandBusy} error={error} open={workspace.switchBoard} close={workspace.closeBoards} edit={workspace.editProject}
          pdf={{ tabs: pdfTabs, active: pdfActive, select: setPdfId, close: hash => {
            setPdfTabs(list => list.filter(t => t.hash !== hash)); setPdfId(id => id === hash ? null : id)
          } }}
          comfy={!generationEnabled || comfyTab === 'closed' ? null : { active: comfyActive, leave: leaveComfy, select: () => setComfyTab('active'), close: () => void run(async () => {
            await window.desktop.closeComfyEditor(); setComfyTab('closed')
          }) }} />
      </StudioTitleBar>
      {pdfActive ? null : comfyActive ? <ComfyEditorToolbar key={workspace.revision} board={api && initial ? activeBoard?.name || 'Untitled board' : null}
        busy={boardBusy} back={leaveComfy} place={workflow => {
          if (!api || boardBusy || !workspace.isCurrent(workspace.revision)) throw new Error('The board is unavailable. No node was added.')
          const id = addGenerator(api, { version: 1, provider: 'comfyui', prompt: '', workflow }, [])
          leaveComfy(); setFocusGenerator(id); toggleDetails(true); requestAnimationFrame(focusBoard)
        }} /> : <div className="board-toolbar" role="toolbar" aria-label="Board actions">
        <button className="import-button" title="Import images at original quality" disabled={!initial || !api || workspace.busy} onClick={() => chooseImport()}><Icon name="image" size={16} />Import</button>
        <button className="import-options" aria-label="Import options" aria-haspopup="menu" aria-expanded={!!importMenu} disabled={!initial || !api || commandBusy}
          onClick={e => setImportMenu(e.currentTarget)}>&#9662;</button>
        {importMenu && <TreeMenu label="Import" anchor={importMenu} x={importMenu.getBoundingClientRect().left} y={importMenu.getBoundingClientRect().bottom}
          close={() => setImportMenu(null)} actions={[{ label: 'Images...', run: () => chooseImport() }, { label: 'PDF document...', run: () => chooseImport(true) }]} />}
        <button title="Add or manage linked Blender and GLB mesh files" disabled={!initial || !api || commandBusy} onClick={()=>meshes.current?.open()}><Icon name="mesh" size={16} />Mesh</button>
        {tripoOn && <button disabled={!initial || !api || commandBusy} title="Add a Tripo turnaround, 3D or processing step. For image creation, use Image generation." onClick={()=>{
          try { addTripoNode(api!,tripo.apiReady);toggleDetails(true) } catch (error) { setError(String(error)) }
        }}><Icon name="step" size={16} />Tripo step</button>}
        <button title="Add a margin callout" disabled={!initial || !api || boardBusy} onClick={() => void run(async () => { addNote(api!); focusBoard() })}><Icon name="note" size={16} />Add note</button>
        <button title="Create an empty image stack in the center of the view" disabled={!initial || !api || boardBusy || layers.penAssigned} onClick={() => void run(async () => {
          api!.setActiveTool({ type: 'selection' })
          makeImageStack(api!, [])
          focusBoard()
        })}><Icon name="layers" size={16} />New stack</button>
        {imageNodesEnabled && <button disabled={!initial || !api || boardBusy || toolChange === 'disabling'} onClick={() => void run(async () => {
          const hasImages = api!.getSceneElements().some(e => e.type === 'image' && !meshCard(e) && api!.getAppState().selectedElementIds[e.id])
          setFocusGenerator(addGenerator(api!, generationEnabled ? undefined : { version: 1, provider: 'tripo', prompt: '', tripo: defaultTripoConfig(hasImages ? 'image-to-image' : 'text-to-image') })); toggleDetails(true); focusBoard()
        })}><Icon name="sparkle" size={16} />Image generation</button>}
        {initial && layers.penAssigned && <button className="drawing-destination" title="Show drawing destination" onClick={() => toggleDetails(true, 'Layers')}><Icon name="edit" size={15} /><span>Ink: {layers.active?.name ?? 'Choose layer'}</span></button>}
        {generationEnabled && <button className="open-comfy" title="Open the local workflow editor in a Mura tab" disabled={openingComfy || !generationActive} onClick={() => void run(async () => {
          setOpeningComfy(true)
          try { await window.desktop.openComfyUI() } finally { setOpeningComfy(false) }
        })}>{openingComfy ? 'Opening ComfyUI...' : 'Open ComfyUI'}<Icon name="board" size={14} /></button>}
        <button className="icon-button fit-board" aria-label="Fit board" title="Fit board" disabled={!initial || !api || workspace.busy} onClick={fitBoard}><Icon name="fit" size={16} /></button>
      </div>}
    </header>
    {settingsOpen && <WorkbenchSettingsDialog initialSection={settingsOpen} mcp={mcp} settings={workspace.cacheSettings} warning={workspace.cacheWarning} error={error} close={() => setSettingsOpen(false)} submit={workspace.saveCacheSettings}
      toolSettings={toolSettings} toolWarning={toolWarning} saveTools={saveTools} connections={() => setConnections(tripoOn ? 'tripo' : 'comfyui')} />}
    {connections && <GenerationSettingsDialog initialProvider={connections} generationEnabled={generationEnabled} tripoEnabled={tripoOn}
      settings={openSettings} close={provider => { lastConnection.current = provider; setConnections(null) }} />}
    {tripoOn && tripoHistory && <dialog ref={tripoDialog} className="entry-dialog tripo-runs-dialog" onCancel={()=>setTripoHistory(false)} aria-label="Tripo run history">
      <span className="eyebrow">THIS BOARD</span><h2>Tripo runs</h2><TripoHistory runs={tripo.runs} actions={tripo} busy={commandBusy}/>
      <div className="dialog-actions"><button onClick={()=>setTripoHistory(false)}>Done</button></div></dialog>}
    <div className="workbench-stage">
    {pdfTabs.map(card => <PdfTab key={pdfOwner + card.hash} card={card} active={pdfActive === card.hash} token={workspace.project?.token ?? null}/>)}
    <div className={'workbench-body' + (pdfActive ? ' behind-pdf' : '')} inert={comfyActive || !!pdfActive}>
    <ProjectSidebar document={workspace.project} busy={commandBusy} open={workspace.switchBoard} edit={workspace.editProject}
      openProject={workspace.open} saveAs={initial && api ? workspace.saveAs : undefined} error={workspace.error} activeId={activeBoard?.id ?? null} />
    <section className="board-workspace" aria-label="Board workspace">
    <input ref={input} type="file" hidden multiple accept="image/png,image/jpeg,image/webp" onChange={event => {
      const files = Array.from(event.target.files || []), pdf = !event.target.multiple; event.target.value = ''
      if (files.length) void run(() => pdf ? addPdf(files[0]) : addImages(files))
    }} />
    <div className="canvas-and-details" onKeyDownCapture={event => {
      if (event.altKey && !event.ctrlKey && !event.metaKey && event.code === 'KeyC') {
        if (!api || boardBusy || importing.current || boardShortcutBlocked(api, event.target)) return
        event.preventDefault(); event.stopPropagation()
        if (!event.repeat) void run(() => copyFileLocation(event.shiftKey ? 'uri' : 'path'))
        return
      }
      if (event.key !== 'F2' || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey || !api || boardBusy || importing.current || boardShortcutBlocked(api, event.target)) return
      const state = api.getAppState()
      if (state.cursorButton === 'down' || state.croppingElementId) return
      const images = api.getSceneElements().filter(item => state.selectedElementIds[item.id])
      if (images.length !== 1 || images[0].type !== 'image' || pdfCard(images[0])) return
      event.preventDefault(); event.stopPropagation()
      if (!event.repeat) { toggleDetails(true); setNameFocus(images[0].id) }
    }}>
    <main className={`board-canvas ${layers.penAssigned ? 'annotating' : ''} ${selected.length === 1 && (isGenerator(selected[0]) || tripoNode(selected[0])) ? 'generation-selected' : ''}`} ref={container} onKeyDownCapture={event => {
      const grid = (event.ctrlKey || event.metaKey) && event.code === 'Quote'
      const objects = event.altKey && event.code === 'KeyS' && !event.ctrlKey && !event.metaKey
      if (!grid && !objects) return
      // The SDK shortcuts otherwise bypass controlled props and disable the other mode.
      event.stopPropagation()
      if (!api || boardShortcutBlocked(api, event.target)) return
      event.preventDefault()
      if (event.repeat) return
      if (grid) setGridMode(mode => mode === 'off' ? lastGridMode.current : 'off')
      else setObjectSnap(value => !value)
    }} onDoubleClickCapture={event => {
      if (!api || boardBusy || layers.penAssigned) return
      if (event.target instanceof Element && event.target.matches('canvas.interactive')) {
        const hit = itemAtPoint(api.getSceneElements(), viewportCoordsToSceneCoords(event, api.getAppState())), card = hit && pdfCard(hit)
        if (card) { event.preventDefault(); event.stopPropagation(); openPdf(card); return }
      }
      editCalloutOnDoubleClick(api, event)
    }} onDragOver={event => event.preventDefault()} onDropCapture={event => {
      if (!event.dataTransfer.files.length) return
      event.preventDefault(); event.stopPropagation()
      const dropped = Array.from(event.dataTransfer.files)
      if (dropped.some(f => f.type === 'application/pdf' || /\.pdf$/i.test(f.name))) {
        if (dropped.length !== 1) { setError('Drop one PDF at a time. No files were imported.'); return }
        void run(() => addPdf(dropped[0], { clientX: event.clientX, clientY: event.clientY })); return
      }
      if (!api || workspace.busy) return
      if (Array.from(event.dataTransfer.files).some(f => /\.(blend|glb)$/i.test(f.name))) {
        if (event.dataTransfer.files.length !== 1) { setError('Drop one mesh file at a time.'); return }
        meshes.current?.drop({clientX:event.clientX,clientY:event.clientY});return
      }
      void run(() => addImages(Array.from(event.dataTransfer.files), { clientX: event.clientX, clientY: event.clientY }))
    }} onCutCapture={event => {
      if (!api || boardShortcutBlocked(api, event.target)) return
      if (!selectedSetup(api.getSceneElements(), api.getAppState().selectedElementIds).some(e => stackVersions(e).length)) return
      event.preventDefault(); event.stopPropagation()
      setMessage('Unstack first to cut every version. Copy transfers the visible cover only.')
    }} onCopyCapture={event => {
      if (copyingImages.current) {
        event.preventDefault(); event.stopPropagation()
        setMessage('Still copying images. Wait for copying to finish before copying again.'); return
      }
      if (!api || boardBusy || boardShortcutBlocked(api, event.target)) return
      const selected = api.getSceneElements().filter(element => api.getAppState().selectedElementIds[element.id])
      if (!selected.length) return
      if (!selected.every(element => element.type === 'image')) {
        const setup = selectedSetup(api.getSceneElements(), api.getAppState().selectedElementIds)
        if (setup.some(element => element.customData?.muraStack)) {
          event.preventDefault(); event.stopPropagation()
          void run(() => exportToClipboard({ type: 'json', elements: setup.map(withoutImageStack), files: api.getFiles() }))
        }
        return
      }
      event.preventDefault(); event.stopPropagation()
      void run(copySelectedImages)
    }}>
      {!initial && !workspace.busy && <div className="canvas-empty"><h2>{workspace.closed ? 'No board open' : 'Your saved files are unchanged.'}</h2>
        <p>{workspace.project ? 'Choose a board from the sidebar, or create a new one. Your boards are saved.' : 'Open a project above, or start a separate unsaved board.'}</p>
        {!workspace.project && <button onClick={workspace.startBlank}>Start a blank unsaved board</button>}</div>}
      {initial && count === 0 && !layers.active && !layers.layers.some(l => !l.hidden && l.strokes.length) && <div className="canvas-welcome">
        <h2>Drop images or a PDF</h2>
        <p>{keyNames('Paste an image with Ctrl+V or choose Add note.')}<br />{isMac ? 'Pinch to zoom. Scroll with two fingers to pan.' : 'Scroll to zoom. Hold Space and drag to pan.'}</p>
      </div>}
      {initial && <Excalidraw key={workspace.mount} projectImageBudget={projectImageBudget} excalidrawAPI={value => { applied.current = { mount: workspace.mount, revision: workspace.revision }; setApi(value) }} initialData={{ ...initial, appState: initialState }} UIOptions={options} autoFocus theme="dark"
        gridModeEnabled={gridMode !== 'off'} objectsSnapModeEnabled={objectSnap}
        viewModeEnabled={boardBusy}
        onDuplicate={(next, previous) => {
          const original = new Set(previous.map(e => e.id))
          return next.map(e => original.has(e.id) ? e : withoutImageStack(e))
        }}
        onPaste={async (data, event) => {
          if (data.elements) {
            try { data.elements = await preparePastedElements(data.elements) }
            catch (error) { setError(String(error)); return false }
          }
          // Keyboard and context-menu paste share the original-preserving importer.
          const files = Array.from(event?.clipboardData?.files || [])
          if (!files.length && (data.elements || data.text || data.mixedContent || data.spreadsheet)) return true
          if (workspace.busy || importing.current) return false
          const revision = workspace.revision
          importing.current = true
          try {
            const scene = await readImageScene(files)
            if (!workspace.isCurrent(revision)) return false
            if (scene) { Object.assign(data, scene, {elements:await preparePastedElements(scene.elements ?? [])}); return true }
            if (!files.length) return true
            setMessage('Importing originals...'); await importOriginals(files)
          } catch (error) { setError(String(error)) }
          finally { importing.current = false }
          return false
        }}
        onChange={(elements, state, files) => {
          if (applied.current.mount !== workspace.mount || applied.current.revision !== workspace.revision || !workspace.isCurrent(applied.current.revision)) return
          setCount(boardItemCount(elements))
          const chosen = elements.filter(e => !e.isDeleted && state.selectedElementIds[e.id])
          const key = JSON.stringify(chosen.map(e => [e.id, e.version, e.versionNonce]))
          if (key !== selectionKey.current) { selectionKey.current = key; setSelected(chosen) }
          workspace.changed(applied.current.revision, elements, state, files)
        }} validateEmbeddable={() => false} />}
      {initial && api && (imageNodesEnabled ? <GenerationOverlay key={`generation-${workspace.revision}`} api={api} jobs={boardJobs} busy={boardBusy} commandBusy={commandBusy || toolChange === 'disabling'} run={id => void generation.run(id)} cancel={job => void generation.cancel(job)} details={() => toggleDetails(true)} error={setError} visitGenerator={navigation.visitGenerator} tripo={tripo} tripoEnabled={tripoOn} generationEnabled={generationActive} />
        : <InactiveGenerationNodes key={`inactive-${workspace.revision}`} api={api} />)}
      {initial && api && <TripoOverlay key={'tripo-'+workspace.revision} api={api} enabled={tripoOn} runs={tripo.runs} details={()=>toggleDetails(true)}/>}
      {initial && api && container.current && <ImageStacks key={`stacks-${workspace.revision}`} api={api} host={container.current} selected={selected} busy={boardBusy || layers.penAssigned} error={setError} reveal={revealStack} revealed={() => setRevealStack(null)} />}
      {editing.menu}
      {initial && api && container.current && !comfyActive && <MeshBoard key={`meshes-${workspace.revision}`} ref={meshes} api={api} host={container.current} selected={selected} token={workspace.project?.token} details={meshDetails}
        importing={importing} busy={commandBusy || layers.penAssigned} error={setError} message={setMessage}/>}
      {layers.penAssigned && <div className="ink-history">
        <button aria-label="Undo annotation" title={keyNames('Undo annotation (Ctrl+Z)')} disabled={boardBusy || !layers.canUndo} onClick={() => layers.undo()}><Icon name="undo" size={16} /></button>
        <button aria-label="Redo annotation" title={keyNames('Redo annotation (Ctrl+Shift+Z)')} disabled={boardBusy || !layers.canRedo} onClick={() => layers.undo(true)}><Icon name="redo" size={16} /></button>
      </div>}
      {initial && api && container.current && (layers.penAssigned || workspace.annotations) && <AnnotationCanvas key={`annotations-${workspace.revision}`} api={api} host={container.current} model={layers} busy={boardBusy} drawing={drawing} />}
    </main>
    {details && <ItemDetails key={workspace.revision} elements={selected} files={api?.getFiles() || {}} close={() => toggleDetails(false)} copy={() => void run(copyOriginal)} rename={renameImage} busy={boardBusy}
      realignNote={id => void run(async () => { if (api && !boardBusy) { realignCallout(api, id); focusBoard() } })}
      inputShelf={api && tripoOn && <TripoInputShelf api={api} selected={selected} busy={commandBusy}/>}
      copyLocation={format => void run(() => copyFileLocation(format))}
      editImage={imageNodesActive ? editImage : undefined} visitGenerator={generationActive ? navigation.visitGenerator : undefined}
      enableGeneration={!generationEnabled && toolSettings && !toolChange ? () => void saveTools({ ...toolSettings, imageGeneration: true }) : undefined}
      tabs={<div role="tablist" aria-label="Inspector" className="inspector-tabs">{(['Details', 'Layers'] as const).map(tab => <button key={tab} role="tab" aria-selected={tab === panel} onClick={() => toggleDetails(true, tab)}>{tab}</button>)}</div>}
      layerPanel={panel === 'Layers' && (initial ? <LayersPanel model={layers} busy={boardBusy || !api} /> : <p className="details-body">Open a board to see its layers.</p>)}
      renameTarget={nameFocus} renameOpened={() => setNameFocus(null)}
      extra={selectedTripo && tripoOn && <div className="tripo-result-actions"><span className="eyebrow">TRIPO RESULT · {selectedTripo.role}</span>
        <button disabled={commandBusy} onClick={()=>void tripo.save(selectedTripo.runId,selectedTripo.outputId)}>Save original Tripo output</button>
        <button disabled={!api || !api.getSceneElements().some(e=>e.id===selectedTripo.generatorId)} onClick={()=>{
          const el=api!.getSceneElements().find(e=>e.id===selectedTripo.generatorId)
          if(el){api!.updateScene({appState:{selectedElementIds:{[el.id]:true}},captureUpdate:CaptureUpdateAction.NEVER});api!.scrollToContent(el)}
        }}>Go to producing step</button></div>}
      content={selectedPdf ? <div className="details-body"><span className="eyebrow">PDF DOCUMENT</span><h2>{selectedPdf.name}</h2><p>{selectedPdf.pages} {selectedPdf.pages === 1 ? 'page' : 'pages'}</p><button className="details-copy" onClick={() => openPdf(selectedPdf)}>Open PDF</button></div>
        : selected.length === 1 && meshCard(selected[0]) ? <div ref={setMeshDetails}/> : api && selected.length===1 && tripoNode(selected[0]) ? <TripoPanel key={selected[0].id} item={selected[0]} api={api} enabled={tripoOn} busy={commandBusy} actions={tripo} settings={openSettings} connections={() => setConnections('tripo')}/> : imageNodesEnabled && api && selected.length === 1 && isGenerator(selected[0]) ? <GenerationPanel key={selected[0].id} api={api} item={selected[0]} job={boardJobs.find(job => job.generatorId === selected[0].id)} busy={boardBusy} commandBusy={commandBusy || toolChange === 'disabling'}
        tripo={tripo} tripoEnabled={tripoOn} generationEnabled={generationActive} settings={openSettings} connections={setConnections} connectionsOpen={!!connections}
        focusPrompt={promptFocus === selected[0].id} promptFocused={() => setPromptFocus(null)}
        run={id => void generation.run(id)} cancel={job => void generation.cancel(job)} importResult={job => void generation.importResult(job)} /> : undefined} />}
    </div>
    <footer className="bottom-bar"><div className="save-status"><span className={`status-dot ${error ? 'failed' : ''}`} /><span role="status" title={message}>{message}</span></div>
      <Notifications error={error} errorVersion={workspace.errorVersion} warning={[workspace.cacheWarning, toolWarning].filter(Boolean).join('\n')} />
      {mcp.mode !== 'off' && <button className="snap-toggle" onClick={() => setSettingsOpen('Agents')}
        title="Local agent permissions for this project. Change or turn off in Settings > Agents.">Agents: {sharingLabels[mcp.mode]}</button>}
      {tripoOn && workspace.project && <button className="tripo-activity" onClick={()=>setTripoHistory(true)}>Tripo runs{tripo.runs.some(r=>r.status==='running')?' · running':''}</button>}
      {generationEnabled && <><GenerationActivity job={navigation.job} outputCount={navigation.outputCount} boardName={workspace.project?.project.boards.find(board => board.id === navigation.job?.boardId)?.name} busy={commandBusy || !generationActive} canReturn={navigation.canReturn} visit={navigation.visit} back={navigation.back} />
      <button className="unload-models" disabled={unloadingModels || !generationActive || commandBusy || generation.jobs.some(job => job.status === 'running')}
        title="Release cached ComfyUI models from GPU memory. The next generation reloads them."
        onClick={() => { setUnloadingModels(true); void run(async () => {
          try {
            const result = await window.desktop.unloadComfyModels()
            setMessage(result === 'not-running' ? 'Nothing to unload. ComfyUI is stopped.' : 'Model unload requested. ComfyUI stays running.')
          }
          finally { setUnloadingModels(false) }
        }) }}>{unloadingModels ? 'Unloading...' : 'Unload models'}</button>
      {waiting && <button className="generation-pending" disabled={commandBusy} onClick={() => {
        if (waiting.boardId !== workspace.project?.boardId || workspace.closed) void workspace.switchBoard(waiting.boardId)
        else void generation.importResult(waiting)
      }}>{waiting.boardId === workspace.project?.boardId ? 'Add waiting results' : 'Results on another board'}</button>}</>}
      <span className="item-count">{count} {count === 1 ? 'item' : 'items'}</span><div className="view-controls">
        <button className="snap-toggle" aria-label="Auto-fit imports" aria-pressed={autoFitImports} title={keyNames('Fit newly imported images inside the display size you picked with Alt+click. Without a picked size, imports keep their usual size.')} onClick={() => setAutoFitImports(value => !value)}>Auto-fit imports <span>{autoFitImports ? 'On' : 'Off'}</span></button>
        <button className="snap-toggle" aria-label="Grid snap" aria-pressed={gridMode !== 'off'} title={keyNames("Toggle dotted grid and grid snapping (Ctrl+'). Restores your last fixed/adaptive mode.")} onClick={() => setGridMode(gridMode === 'off' ? lastGridMode.current : 'off')}>Grid snap <span>{gridMode !== 'off' ? 'On' : 'Off'}</span></button>
        <label><select aria-label="Grid mode" value={gridMode} onChange={event => setGridMode(event.target.value)}><option value="off">Off</option><option value="fixed">Fixed dots</option><option value="adaptive">Adaptive dots</option></select></label>
        <span className="grid-step" data-testid="grid-size">{gridSize} units</span>
        <button className="snap-toggle" aria-label="Object snap" aria-pressed={objectSnap} title={keyNames('Align edges and centers with other images/items while dragging, with alignment guides (Alt+S).')} onClick={() => setObjectSnap(value => !value)}>Object snap <span>{objectSnap ? 'On' : 'Off'}</span></button>
        <ZoomReadout api={api} />{(['Details', 'Layers'] as const).map(tab => <button key={tab} className={'details-toggle' + (details && panel === tab ? ' active' : '')} aria-pressed={details && panel === tab} onClick={() => toggleDetails(!details || panel !== tab, tab)}><Icon name={tab === 'Details' ? 'details' : 'layers'} size={16} />{tab}</button>)}</div>
    </footer>
    </section>
    </div>
    </div>
  </div>
}
