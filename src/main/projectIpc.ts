import { app, clipboard, dialog, ipcMain, type BrowserWindow, type IpcMainInvokeEvent } from 'electron'
import { pollFeed } from './boardFeed'
import { registerBoardMcp } from './boardMcp/bridge'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import type { BoardSnapshot, ProjectChange } from '../shared/project'
import { atomicWrite, createProject, hasRecovery, openProject, optionalText, recoverProject, type ProjectSession } from './projectStore'
import { AssetCache } from './assetCache'
import { DesktopOriginals } from './projectOriginals'
import { record } from './projectFormat'
import { readCacheSettings, writeCacheSettings } from './cacheSettings'
import { ToolPreferences } from './toolSettings'
import { registerGenerationIpc } from './generation/ipc'
import { registerMeshIpc } from './mesh/ipc'
import { registerTripoIpc } from './tripo/ipc'
import { meshCard, type MeshCard } from '../shared/mesh'
import { allBoardImages } from '../shared/imageStack'
import { MeshSources, regular } from './mesh/sources'
import { copyBoardMeshes } from './mesh/portableBoard'
import { pdfHashes } from '../shared/pdf'
import { checkPdf, copyPdfs, readPdf, storePdf } from './pdfOriginals'
import { prompt } from './fileDialog'

export async function registerProjectIpc(window: BrowserWindow, userData: string, assertTrusted: (event: IpcMainInvokeEvent) => void) {
  const tools = await ToolPreferences.open(userData)
  let session: ProjectSession | null = null, closing = false, mayClose = false, choosing = false
  let closeHandlerReady = false, responsive = true, nativeClosing = false
  const local = join(userData, 'project-views'), recent = join(userData, 'last-project.json')
  const assetCache = new AssetCache(), originals = new DesktopOriginals(assetCache)
  let draftRoot: string | undefined
  function pdfRoot(token: string | null) {
    if (token !== null) return active(token).root
    if (!draftRoot) {
      draftRoot = mkdtempSync(join(tmpdir(), 'mura-pdf-draft-'))
      mkdirSync(join(draftRoot, 'assets'))
    }
    return draftRoot
  }
  window.once('closed', () => { if (draftRoot) rmSync(draftRoot, { recursive: true, force: true }) })
  let cachePreferences: Awaited<ReturnType<typeof readCacheSettings>>
  const settingsReady = readCacheSettings(userData).then(value => { cachePreferences = value; assetCache.configure(value.settings) })
  const handle = (name: string, action: (...args: any[]) => unknown) => ipcMain.handle(`mura:${name}`, (event, ...args) => {
    assertTrusted(event); return action(...args)
  })
  handle('get-cache-settings', async () => { await settingsReady; return cachePreferences })
  handle('set-cache-settings', async (value: unknown) => {
    await settingsReady
    const settings = await writeCacheSettings(userData, value)
    assetCache.configure(settings); cachePreferences = { settings }; return settings
  })
  const shareProject = registerBoardMcp(window, userData, () => session, handle)
  const activate = async (next: ProjectSession, knownAssets?: Record<string, string>) => {
    await atomicWrite(recent, JSON.stringify({ root: next.root, boardId: next.boardId }, null, 2) + '\n')
    shareProject(next)
    if (session?.token !== next.token) meshes.deactivate()
    const known = originals.current === next.originals ? knownAssets : undefined
    session = next; originals.current = next.originals; return next.document(known)
  }
  const load = async (root: string, boardId?: string, knownAssets?: Record<string,string>) => {
    await settingsReady
    try { return await openProject(root, local, boardId, originals, knownAssets) } catch (error) {
      if (!await hasRecovery(root, boardId)) throw error
      const choice = await dialog.showMessageBox(window, { type: 'warning', title: 'Project could not be opened',
        message: 'Restore the previous saved board?', detail: `${String(error)}\n\n${root}\n\nThe damaged file will be kept. The previous saved version may not contain your latest edits.`,
        buttons: ['Cancel', 'Restore previous version'], defaultId: 0, cancelId: 0 })
      if (choice.response !== 1) throw error
      assetCache.clear()
      return recoverProject(root, local, boardId, originals, knownAssets)
    }
  }
  const choose = async (create: boolean, snapshot?: BoardSnapshot, sourceToken?: string | null) => {
    if (choosing) throw new Error('A project dialog is already open')
    choosing = true
    try {
      const choice = await dialog.showOpenDialog(window, { ...prompt(create ? 'Save as a new project: choose an empty folder' : 'Open Mura project folder'),
        properties: create ? ['openDirectory', 'createDirectory'] : ['openDirectory'] })
      if (choice.canceled || !choice.filePaths[0]) return null
      assetCache.clear()
      const cards = create && snapshot ? Array.from(allBoardImages(snapshot.elements), meshCard).filter((c): c is MeshCard => !!c) : []
      const ids = [...new Set(cards.map(c => c.sourceId))]
      let copyMeshes: ((root:string)=>Promise<void>) | undefined
      if (ids.length) {
        if (!session) throw new Error('Open the project that owns these mesh sources before copying.')
        const db=new MeshSources(session.root,session.project.id,userData)
        let bytes=0
        for (const id of ids) bytes+=(await regular(await db.path(id))).size
        const answer=await dialog.showMessageBox(window,{message:'Make a portable copy of this board?',detail:ids.length+' mesh source(s), up to '+ Math.ceil(bytes/1048576)+' MiB of originals. The current project stays unchanged.',buttons:['Cancel','Copy board'],defaultId:0,cancelId:0})
        if(answer.response!==1)return null
        copyMeshes=root=>copyBoardMeshes(db,cards,root,meshes.verifyCopy)
      }
      const hashes = create && snapshot ? pdfHashes(snapshot.elements) : []
      const source = hashes.length ? pdfRoot(sourceToken === undefined ? session?.token ?? null : sourceToken) : null
      const next = create ? await createProject(choice.filePaths[0], local, snapshot!, async root => {
        await copyMeshes?.(root)
        if (source) await copyPdfs(source, root, hashes)
      }, originals) : await load(choice.filePaths[0])
      return await activate(next)
    } finally { choosing = false }
  }
  handle('restore-project', async () => {
    assetCache.clear()
    const text = await optionalText(recent)
    if (text === null) return null
    const saved = JSON.parse(text)
    if (typeof saved.root !== 'string') throw new Error('Last-project settings are unreadable. Open a project folder explicitly.')
    return activate(await load(saved.root, saved.boardId))
  })
  handle('create-project', (snapshot: BoardSnapshot, token?: string | null) => choose(true, snapshot, token))
  handle('open-project', () => choose(false))
  const active = (token: string) => {
    if (!session || session.token !== token) throw new Error('This board is no longer the active project')
    return session
  }
  const generation = registerGenerationIpc(window, userData, active, handle, tools)
  handle('store-pdf', (token: string | null, bytes: Uint8Array) => storePdf(pdfRoot(token), bytes))
  handle('read-pdf', async (token: string | null, hash: string) => new Uint8Array(await readPdf(pdfRoot(token), hash)))
  handle('check-pdf', async (token: string | null, hash: string) => { await checkPdf(pdfRoot(token), hash) })
  handle('copy-file-location', async (token: string, kind: string, id: string, format: string) => {
    const current = active(token)
    if (typeof id !== 'string' || !['image', 'mesh', 'pdf'].includes(kind) || !['uri', 'path'].includes(format)) throw new Error('Invalid file location request')
    await current.settle()
    const path = kind === 'pdf' ? await checkPdf(current.root, id) : kind === 'image' ? await current.savedImagePath(id)
      : await new MeshSources(current.root, current.project.id, userData).path(id)
    if (kind === 'mesh') await regular(path)
    active(token)
    clipboard.writeText(format === 'uri' ? pathToFileURL(path).href : path)
  })
  handle('get-tool-settings', () => tools.current)
  const meshes=registerMeshIpc(window, userData, active, handle)
  const tripo=registerTripoIpc(window,userData,active,handle,tools,meshes.adoptGenerated)
  handle('set-tool-settings', (value: unknown) => tools.save(value,generation.assertIdle,tripo.assertIdle))
  handle('board-feed', (token: string, stamp: string) => {
    const owner = active(token)
    return pollFeed(app.commandLine.getSwitchValue('board-feed'), owner.project.id, owner.boardId, stamp)
  })
  handle('switch-board', async (token: string, id: string, knownAssets: Record<string, string> = {}) => {
    const current = active(token); await current.settle()
    if (!record(knownAssets) || Object.values(knownAssets).some(value => typeof value !== 'string')) throw new Error('Invalid image cache identifiers')
    return activate(await load(current.root, id, knownAssets), knownAssets)
  })
  handle('edit-project', async (token: string, change: ProjectChange) => {
    const current = active(token), id = await current.edit(change)
    return id === current.boardId ? current.document() : activate(await load(current.root, id))
  })
  handle('save-project', (token: string, snapshot: BoardSnapshot) => {
    if (!session || session.token !== token) throw new Error('This board is no longer the active project')
    return session.save(snapshot)
  })
  handle('confirm-unsaved', async (reason: string) => {
    if (reason === 'draft') {
      const choice = await dialog.showMessageBox(window, { type: 'question', title: 'Unsaved board',
        message: 'Save this board before leaving?',
        detail: 'Choose an empty folder to save your board and its original files. Discarding will lose your unsaved changes.',
        buttons: ['Save project...', 'Discard unsaved changes', 'Keep open'], defaultId: 0, cancelId: 2 })
      return choice.response === 0 ? 'save' : choice.response === 1 ? 'discard' : 'keep'
    }
    if (reason !== 'save-failed') throw new Error('Invalid close reason')
    const choice = await dialog.showMessageBox(window, { type: 'warning', title: 'Unsaved changes',
      message: 'Saving failed. Discard unsaved changes?',
      detail: 'Choose Keep open to save a project copy or resolve the error. Existing saved files will not be deleted.',
      buttons: ['Keep open', 'Discard unsaved changes'], defaultId: 0, cancelId: 0 })
    return choice.response === 1 ? 'discard' : 'keep'
  })
  async function closeWithoutEditor() {
    nativeClosing = true
    try {
      const choice = await dialog.showMessageBox(window, { type: 'warning', title: 'Editor unavailable',
        message: 'The editor cannot confirm that your latest changes are saved. Close anyway?',
        detail: 'Changes not yet sent to the save process may be lost. Existing saved files will be kept.',
        buttons: ['Keep open', 'Close anyway'], defaultId: 0, cancelId: 0 })
      if (choice.response === 1) {
        await session?.settle()
        await tripo.shutdown(); await generation.shutdown()
        mayClose = true; window.close()
      }
    } catch (error) { console.error('Could not confirm closing Mura; window kept open:', error) }
    finally { nativeClosing = false }
  }
  function requestClose() {
    if (closing || nativeClosing) return
    if (closeHandlerReady && responsive) { closing = true; window.webContents.send('mura:close-requested') }
    else void closeWithoutEditor()
  }
  function unavailable() {
    closeHandlerReady = false
    if (closing) { closing = false; requestClose() }
  }
  handle('close-handler-ready', (ready: boolean) => {
    if (typeof ready !== 'boolean') throw new Error('Invalid close handler state')
    if (ready) closeHandlerReady = true
    else unavailable()
  })
  window.webContents.on('render-process-gone', unavailable)
  window.webContents.on('did-start-navigation', (_event, _url, inPlace, mainFrame) => { if (mainFrame && !inPlace) unavailable() })
  window.on('unresponsive', () => { responsive = false; if (closing) { closing = false; requestClose() } })
  window.on('responsive', () => { responsive = true })
  window.on('close', event => { if (!mayClose) { event.preventDefault(); requestClose() } })
  handle('finish-close', async (close: boolean) => {
    if (typeof close !== 'boolean') throw new Error('Invalid close response')
    if (!closing || nativeClosing) return
    closing = false
    if (close) { await tripo.shutdown(); await generation.shutdown(); mayClose = true; window.close() }
  })
  return (request: Request & { initiatorOrigin?: string }, appUrl: string) => originals.respond(request, appUrl)
}
