import { useCallback, useEffect, useRef, useState } from 'react'
import type { ExcalidrawProps } from '@excalidraw/excalidraw/types'
import type { BoardSnapshot, ProjectChange, ProjectDocument } from '../shared/project'
import { snapshotStore, type Snapshot } from './snapshot'
import { SaveCoordinator } from './saveCoordinator'
import { SceneCache } from './sceneCache'
import { defaultCacheSettings, type CacheSettings } from '../shared/cacheSettings'
import { boardImageFiles } from '../shared/imageStack'

const empty: Snapshot = { elements: [], files: {}, appState: { theme: 'dark', viewBackgroundColor: '#ffffff' } }
export function useProject(isImporting: () => boolean, syncEditor: () => void) {
  const [initial, setInitial] = useState<Snapshot | null>(null), [mount, setMount] = useState(0)
  const [revision, setRevision] = useState(0), activeRevision = useRef(0)
  const cache = useRef(new SceneCache())
  const [cacheSettings, setCacheSettings] = useState(defaultCacheSettings), [cacheWarning, setCacheWarning] = useState('')
  const [project, setProject] = useState<ProjectDocument | null>(null), [busy, setBusy] = useState(true)
  const [message, setMessage] = useState('Opening workspace...')
  const [saveStatus, setSaveStatus] = useState('Saved')
  const [{ message: error, id: errorVersion }, setFailure] = useState({ message: '', id: 0 })
  const setError = useCallback((message: string) => setFailure(previous => message
    ? { message, id: previous.id + 1 } : previous.message ? { ...previous, message: '' } : previous), [])
  const latest = useRef(empty), current = useRef<ProjectDocument | null>(null)
  const [annotations, setAnnotations] = useState<Snapshot['annotations']>()
  const queue = useRef<SaveCoordinator<Snapshot> | null>(null), draftDirty = useRef(false)
  const keys = useRef<{ content: string; view: string } | null>(null), working = useRef(true)
  const knownFiles = useRef<Snapshot['files']>({})
  const tabs = useRef<string[]>([]), visible = useRef(false)
  const [openBoards, setOpenBoards] = useState<string[]>([]), [closed, setClosed] = useState(false)

  function rememberTabs(document: ProjectDocument | null, ids: string[]) {
    tabs.current = ids; setOpenBoards(ids)
    if (document) {
      try { localStorage.setItem(`mura-open-boards:${document.root}`, JSON.stringify(ids)) }
      catch { setError('Your boards are saved, but Mura could not remember the open tabs on this computer.') }
    }
  }
  function restoredTabs(document: ProjectDocument) {
    const all = document.project.boards.map(board => board.id)
    try {
      const saved = localStorage.getItem(`mura-open-boards:${document.root}`)
      if (saved === null) return { ids: all, warning: '' }
      const value: unknown = JSON.parse(saved)
      if (!Array.isArray(value) || value.some(id => typeof id !== 'string')) throw new Error('Invalid tab list')
      return { ids: [...new Set(value as string[])].filter(id => all.includes(id)), warning: '' }
    } catch { return { ids: all, warning: 'Open-tab preferences could not be read; the project boards were reopened. Saved content is unchanged.' } }
  }

  function read(): Snapshot {
    const value = latest.current
    return { elements: structuredClone(value.elements), annotations: value.annotations, appState: structuredClone(value.appState),
      files: boardImageFiles(value.elements, value.files) }
  }
  function adopt(document: ProjectDocument | null, snapshot: Snapshot, status: string, restoreTabs = false, allowReuse = false) {
    if (!allowReuse || !visible.current) cache.current.clear()
    let reuseEditor = false
    if (document) {
      const prepared = cache.current.prepare({ ...document, snapshot: snapshot as unknown as BoardSnapshot }, latest.current as unknown as BoardSnapshot)
      document = prepared.document; snapshot = document.snapshot as unknown as Snapshot; reuseEditor = prepared.reuseEditor
    }
    const remembered = document && current.current?.root !== document.root ? restoredTabs(document) : { ids: tabs.current, warning: '' }
    const ids = document ? restoreTabs && remembered.ids.length === 0 ? [] : [...new Set([...remembered.ids, document.boardId])] : []
    visible.current = !document || ids.length > 0
    queue.current?.dispose(); current.current = document; knownFiles.current = snapshot.files
    latest.current = snapshot; keys.current = null; draftDirty.current = false
    setAnnotations(snapshot.annotations)
    queue.current = document ? new SaveCoordinator(read, async value => {
      const files = Object.fromEntries(Object.entries(value.files).filter(([id, file]) => knownFiles.current[id]?.dataURL !== file.dataURL))
      await window.desktop.saveProject(document.token, { ...value, files } as unknown as BoardSnapshot)
      knownFiles.current = value.files
    }, (status, failure) => { setSaveStatus(status); setMessage(status); setError(failure || '') }) : null
    setSaveStatus('Saved')
    setRevision(++activeRevision.current)
    setProject(document); setInitial(visible.current ? snapshot : null); setClosed(!visible.current)
    if (!reuseEditor) setMount(n => n + 1)
    setMessage(visible.current ? status : 'All boards saved'); setError(document?.warning || remembered.warning)
    rememberTabs(document, ids)
  }
  useEffect(() => {
    let alive = true
    void (async () => {
      try {
        const preferences = await window.desktop.getCacheSettings()
        if (!alive) return
        cache.current.configure(preferences.settings); setCacheSettings(preferences.settings); setCacheWarning(preferences.warning || '')
        const document = await window.desktop.restoreProject()
        if (!alive) return
        if (document) adopt(document, document.snapshot as unknown as Snapshot, 'Project opened', true)
        else {
          const snapshot = await snapshotStore()
          if (alive) adopt(null, snapshot || empty, snapshot ? 'Development snapshot loaded; save as a project to enable autosave' : 'Choose a project folder to enable autosave')
        }
      } catch (e) { if (alive) { setError(String(e)); setMessage('Could not open workspace; saved files were not replaced') } }
      finally { if (alive) { working.current = false; setBusy(false) } }
    })()
    const unsubscribe = window.desktop.onCloseRequested(() => { void close() })
    return () => { alive = false; unsubscribe(); queue.current?.dispose() }
  }, [])
  const isCurrent = (revision: number) => visible.current && revision === activeRevision.current
  function changeAnnotations(revision: number, layers: NonNullable<Snapshot['annotations']>) {
    if (!isCurrent(revision) || working.current) return false
    latest.current = { ...latest.current, annotations: layers }; setAnnotations(layers)
    if (queue.current) queue.current.changed()
    else { draftDirty.current = true; setMessage('Unsaved annotations; choose Save project as...') }
    return true
  }
  function changed(revision: number, ...[elements, state, files]: Parameters<NonNullable<ExcalidrawProps['onChange']>>) {
    if (!isCurrent(revision)) return
    const live = elements.filter(e => !e.isDeleted)
    latest.current = { elements: live, files, annotations: latest.current.annotations, appState: { scrollX: state.scrollX, scrollY: state.scrollY, zoom: state.zoom,
      theme: state.theme, viewBackgroundColor: state.viewBackgroundColor } }
    // Revision keys avoid serializing original image strings on pointer movement.
    const content = JSON.stringify([live.map(e => [e.id, e.version, e.versionNonce]), state.viewBackgroundColor])
    const view = JSON.stringify([state.scrollX, state.scrollY, state.zoom.value, state.theme])
    const previous = keys.current; keys.current = { content, view }
    if (!previous || (previous.content === content && previous.view === view)) return
    if (current.current) queue.current!.changed()
    else if (previous.content !== content) { draftDirty.current = true; setMessage('Unsaved board; choose Save project as...') }
  }
  async function operation(action: () => Promise<void>) {
    if (working.current || isImporting()) { setError('Wait for the current operation to finish.'); return false }
    working.current = true; setBusy(true); setError('')
    try { syncEditor(); await action(); return true } catch (e) { setError(String(e)); return false }
    finally { working.current = false; setBusy(false) }
  }
  async function saveAs() {
    if (!visible.current) return
    await operation(async () => {
      // Save-as must remain available when the original destination cannot be saved.
      const old = queue.current; old?.dispose(); await old?.settle()
      try {
        const document = await window.desktop.createProject(read() as unknown as BoardSnapshot, current.current?.token ?? null)
        if (document) adopt(document, document.snapshot as unknown as Snapshot, 'Saved')
      } finally { if (old && old === queue.current && old.dirty) old.changed() }
    })
  }
  async function saveCacheSettings(value: CacheSettings) {
    return operation(async () => {
      const saved = await window.desktop.setCacheSettings(value)
      cache.current.configure(saved); setCacheSettings(saved); setCacheWarning('')
    })
  }
  async function save() {
    if (!visible.current) return
    if (!current.current) return saveAs()
    await operation(async () => { queue.current!.changed(); await queue.current!.flush() })
  }
  async function flush(revision: number, snapshot?: Snapshot) {
    if (!isCurrent(revision) || !current.current || !queue.current) throw new Error('Open and save the originating board before generating.')
    if (snapshot) latest.current = { ...snapshot, annotations: latest.current.annotations }
    queue.current.changed(); await queue.current.flush()
    if (!isCurrent(revision)) throw new Error('The active board changed while saving.')
  }
  async function open() {
    await operation(async () => {
      if (current.current) await queue.current!.flush()
      else if (draftDirty.current && !await window.desktop.confirmDiscard('unsaved')) return
      const document = await window.desktop.openProject()
      if (document) adopt(document, document.snapshot as unknown as Snapshot, 'Project opened')
    })
  }
  async function openOld() {
    await operation(async () => {
      if (current.current) await queue.current!.flush()
      else if (draftDirty.current && !await window.desktop.confirmDiscard('unsaved')) return
      const snapshot = await snapshotStore()
      if (!snapshot) throw new Error('No old development snapshot exists in this app profile and page origin.')
      adopt(null, snapshot, 'Development snapshot loaded; save as a project to enable autosave')
    })
  }
  async function switchBoard(id: string) {
    if (visible.current && id === current.current?.boardId) return true
    return operation(async () => {
      if (!current.current) return
      await queue.current!.flush()
      const document = await window.desktop.switchBoard(current.current.token, id, cache.current.knownAssets(latest.current.files))
      adopt(document, document.snapshot as unknown as Snapshot, 'Board opened', false, true)
    })
  }
  async function editProject(change: ProjectChange) {
    return operation(async () => {
      if (!current.current) throw new Error('Save this board to a project folder first.')
      await queue.current!.flush()
      const document = await window.desktop.editProject(current.current.token, change)
      if (document.boardId !== current.current.boardId) adopt(document, document.snapshot as unknown as Snapshot, 'Board created', false, true)
      else { current.current = document; setProject(document); setMessage('Saved') }
    })
  }
  async function closeBoards(ids: string[]) {
    await operation(async () => {
      let document = current.current
      if (!document) {
        if (!visible.current || !ids.includes('draft')) return
        // Closing an unsaved draft must never discard it implicitly.
        if (draftDirty.current) {
          document = await window.desktop.createProject(read() as unknown as BoardSnapshot, null)
          if (!document) return
          adopt(document, document.snapshot as unknown as Snapshot, 'Saved')
        }
      } else {
        await queue.current!.flush()
        const remaining = tabs.current.filter(id => !ids.includes(id))
        if (visible.current && ids.includes(document.boardId) && remaining.length) {
          const index = Math.min(tabs.current.indexOf(document.boardId), remaining.length - 1)
          const next = await window.desktop.switchBoard(document.token, remaining[index])
          adopt(next, next.snapshot as unknown as Snapshot, 'Board opened')
          rememberTabs(next, remaining); return
        }
        if (!ids.includes(document.boardId)) { rememberTabs(document, remaining); return }
      }
      visible.current = false; setInitial(null); setClosed(true)
      cache.current.clear()
      setMessage(document ? 'All boards saved' : 'No board open')
      rememberTabs(document, [])
    })
  }
  async function close() {
    if (working.current || isImporting()) {
      setError('Wait for the current operation to finish before closing.'); await window.desktop.finishClose(false); return
    }
    working.current = true; setBusy(true)
    let allow = false
    try {
      syncEditor()
      if (current.current) { await queue.current!.flush(); allow = true }
      else allow = !draftDirty.current || await window.desktop.confirmDiscard('unsaved')
    } catch (e) {
      setError(String(e)); allow = await window.desktop.confirmDiscard('save-failed')
    } finally {
      working.current = false; setBusy(false); await window.desktop.finishClose(allow)
    }
  }
  useEffect(() => {
    const shortcut = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.code === 'KeyS') {
        event.preventDefault(); event.stopImmediatePropagation(); void (event.shiftKey ? saveAs() : save())
      }
    }
    window.addEventListener('keydown', shortcut, true)
    return () => window.removeEventListener('keydown', shortcut, true)
  })
  return { initial, mount, revision, isCurrent, project, busy, closed, openBoards, closeBoards, message, error, errorVersion, setMessage, setError, changed, read, flush, save, saveAs, open, openOld, switchBoard, editProject, cacheSettings, cacheWarning, saveCacheSettings,
    canAppend: () => isCurrent(revision) && !working.current && !isImporting(),
    imageBudgetForViewport: () => cache.current.remainingImageBytes,
    annotations, changeAnnotations, saveStatus, startBlank: () => adopt(null, empty, 'Choose a project folder to enable autosave') }
}
