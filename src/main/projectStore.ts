import { createHash, randomUUID } from 'node:crypto'
import { constants, copyFile, link, lstat, mkdir, mkdtemp, readFile, readdir, realpath, rm } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import type { BoardSnapshot, ImageFile, ProjectChange, ProjectDocument, ProjectManifest, SceneElement } from '../shared/project'
import { extensions, localView, record, stableJSON, validateBoard, validateManifest, validateSnapshot, type AssetReference, type BoardFile } from './projectFormat'
import { originalSize, type AssetCache } from './assetCache'
import { boundedMap, DesktopOriginals, isOriginalURL, mediaHeavy, originalName, originalPath, type ProjectOriginals } from './projectOriginals'
import { allBoardImages, hasImageStack } from '../shared/imageStack'
import { meshCard } from '../shared/mesh'
import { readMeshIndex } from './mesh/sources'
import { pdfHashes } from '../shared/pdf'
import { checkPdf, readPdf } from './pdfOriginals'
import { atomicWrite } from './atomicWrite'
export { atomicWrite }

const missing = (error: unknown) => (error as NodeJS.ErrnoException).code === 'ENOENT'
const digest = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex')
async function directory(path: string, create = false) {
  if (create) await mkdir(path, { recursive: true })
  const info = await lstat(path)
  if (!info.isDirectory() || info.isSymbolicLink()) throw new Error(`Project directory must not be a link: ${path}`)
}
async function readSafe(path: string): Promise<Buffer> {
  const info = await lstat(path)
  if (!info.isFile() || info.isSymbolicLink()) throw new Error(`Expected a regular project file: ${path}`)
  return readFile(path)
}
export async function optionalText(path: string): Promise<string | null> {
  try { return (await readSafe(path)).toString('utf8') } catch (e) { if (missing(e)) return null; throw e }
}
async function metadata(root: string) {
  const text = await optionalText(join(root, 'project.json'))
  if (text === null) throw new Error('This folder does not contain project.json')
  let project: unknown
  try { project = JSON.parse(text) } catch { throw new Error('Project metadata is unreadable; original file was not changed') }
  validateManifest(project)
  await directory(join(root, 'boards')); await directory(join(root, 'assets'))
  return { project, text }
}
function parseBoard(text: string, id: string): BoardFile {
  let board: unknown
  try { board = JSON.parse(text) } catch { throw new Error('Board JSON is unreadable; original file was not changed') }
  validateBoard(board, id); return board
}
async function checkMeshRefs(root: string, elements: BoardFile['elements']) {
  const cards = Array.from(allBoardImages(elements), meshCard).filter(c => !!c)
  if (!cards.length) return false
  const index = await readMeshIndex(root)
  for (const card of cards) if (!Object.hasOwn(index.sources, card.sourceId)) throw new Error('Mesh card has no registered source: ' + card.sourceId)
  return true
}
const assetVersion = (asset: AssetReference) => `${asset.hash}:${asset.mimeType}:${asset.created}`
async function verifyOriginals(scope: ProjectOriginals, refs: Iterable<AssetReference>) {
  const unique = new Map(Array.from(refs, ref => [originalName(ref), ref]))
  await boundedMap([...unique.values()], ref => scope.cache.verifyOriginal(originalPath(scope.root, ref), ref.hash, ref.mimeType))
}
async function loadAssets(root: string, board: BoardFile, cache?: AssetCache, scope?: ProjectOriginals, known: Record<string,string> = {}): Promise<Record<string, ImageFile>> {
  const assets = Object.entries(board.assets)
  if (scope && await mediaHeavy(board.elements, assets, ([,ref]) => originalSize(originalPath(root, ref)))) {
    await verifyOriginals(scope, assets.map(([,ref]) => ref))
    return Object.fromEntries(assets.map(([id, ref]) => [id, scope.file(id, ref)]))
  }
  const entries: [string, ImageFile][] = []
  for (const [id, asset] of assets) {
    if (scope && known[id] === 'disk:' + assetVersion(asset)) {
      await scope.cache.verifyOriginal(originalPath(root,asset),asset.hash,asset.mimeType)
      entries.push([id,scope.file(id,asset)]); continue
    }
    if (cache) {
      const dataURL = await cache.read(join(root, 'assets', `${asset.hash}.${extensions[asset.mimeType]}`), asset.hash, asset.mimeType)
      entries.push([id, { id, mimeType: asset.mimeType, created: asset.created, dataURL }]); continue
    }
    let bytes: Buffer
    try { bytes = await readSafe(join(root, 'assets', `${asset.hash}.${extensions[asset.mimeType]}`)) }
    catch (error) { throw new Error(`Could not read asset ${asset.hash}: ${String(error)}`) }
    if (digest(bytes) !== asset.hash) throw new Error(`Asset integrity check failed: ${asset.hash}`)
    entries.push([id, { id, mimeType: asset.mimeType, created: asset.created, dataURL: `data:${asset.mimeType};base64,${bytes.toString('base64')}` }])
  }
  return Object.fromEntries(entries)
}
async function storeOriginal(path: string, bytes: Buffer, hash: string) {
  try {
    if (digest(await readSafe(path)) !== hash) throw new Error(`Existing asset is damaged: ${hash}`)
  } catch (error) {
    if (!missing(error)) throw error
    await atomicWrite(path, bytes)
  }
}
function encodedSize(url: string) {
  return Math.floor((url.length - url.indexOf(',') - 1) * 3 / 4) - (url.endsWith('==') ? 2 : url.endsWith('=') ? 1 : 0)
}

export class ProjectSession {
  readonly token = randomUUID()
  private queue: Promise<unknown> = Promise.resolve()
  private warning?: string
  constructor(readonly root: string, private localRoot: string, public project: ProjectManifest,
    private manifestText: string, private board: BoardFile, private boardText: string,
    private snapshot: BoardSnapshot, warning?: string, readonly originals?: ProjectOriginals) { this.warning = warning }
  document(knownAssets: Record<string, string> = {}): ProjectDocument {
    const assetVersions = Object.fromEntries(Object.entries(this.board.assets).map(([id, asset]) => {
      const inline = assetVersion(asset)
      return [id, isOriginalURL(this.snapshot.files[id].dataURL) && knownAssets[id] !== inline ? 'disk:' + inline : inline]
    }))
    const files = Object.fromEntries(Object.entries(this.snapshot.files).filter(([id]) => assetVersions[id].startsWith('disk:') || knownAssets[id] !== assetVersions[id]))
    return structuredClone({ token: this.token, root: this.root, project: this.project, boardId: this.board.id,
      snapshot: { ...this.snapshot, files }, assetVersions, warning: this.warning })
  }
  get boardId() { return this.board.id }
  // Read a saved board without changing tabs or loading its media.
  async savedBoard(id: string): Promise<BoardFile> {
    return (await this.savedVersion(id)).board
  }
  async savedVersion(id: string) {
    await this.settle()
    const { project, text } = await metadata(this.root)
    if (text !== this.manifestText) throw new Error('Project changed outside Mura; reopen it before continuing')
    selectedBoard(project, id)
    const saved = await optionalText(join(this.root, 'boards', id + '.json'))
    if (saved === null) throw new Error('Board file is missing')
    if (id === this.boardId && saved !== this.boardText) throw new Error('Board changed outside Mura; reopen it before continuing')
    return { board: parseBoard(saved, id), text: saved }
  }
  // Serialize with saves and tab changes, but never adopt a background board or touch its local view.
  appendSection(version: { board: BoardFile; text: string }, additions: SceneElement[], files: ImageFile[], check: () => void) {
    const task = this.queue.then(async () => {
      const { board, text } = version
      selectedBoard(this.project, board.id)
      if (board.id === this.boardId) throw Error('Cannot append in the background to the active board.')
      const path = join(this.root, 'boards', board.id + '.json')
      const unchanged = async () => {
        const current = await metadata(this.root)
        if (current.text !== this.manifestText || await optionalText(path) !== text)
          throw Error('Project or board changed outside Mura. Refresh read_board; no external edits were overwritten.')
        check()
      }
      await unchanged()
      if (this.originals) await verifyOriginals(this.originals, Object.values(board.assets))
      else await loadAssets(this.root, board)
      await checkMeshRefs(this.root, board.elements)
      for (const hash of pdfHashes(board.elements)) await checkPdf(this.root, hash)
      const assets = { ...board.assets }
      for (const file of files) {
        check()
        if (Object.hasOwn(assets, file.id)) throw Error('Duplicate image identifier')
        assets[file.id] = (await this.storeImage(file, undefined)).ref
      }
      const next = { ...board, assets, elements: [...board.elements, ...additions] }
      validateBoard(next, board.id)
      const nextText = stableJSON(next)
      check()
      await directory(join(this.root, '.mura-local'), true)
      await atomicWrite(join(this.root, '.mura-local', board.id + '.previous.json'), text, unchanged)
      await atomicWrite(path, nextText, unchanged)
    })
    this.queue = task.catch(() => {}); return task
  }
  async savedImagePath(id: string) {
    if (!Object.hasOwn(this.board.assets, id)) throw new Error('Save this image to the project before copying its location.')
    await directory(join(this.root, 'assets'))
    const path = originalPath(this.root, this.board.assets[id])
    await originalSize(path)
    return path
  }
  get savedElements() { return this.board.elements }
  async savedImage(id: string, maxBytes = Infinity): Promise<Buffer | undefined> {
    if (!Object.hasOwn(this.board.assets, id)) return
    if (this.originals) return this.originals.bytes(this.board.assets[id], maxBytes)
    const url = this.snapshot.files[id].dataURL
    if (encodedSize(url) > maxBytes) throw new Error(`Image exceeds the ${maxBytes / 1_000_000} MB limit`)
    return Buffer.from(url.slice(url.indexOf(',') + 1), 'base64')
  }
  save(snapshot: BoardSnapshot, source = this.originals): Promise<void> {
    const owned = structuredClone(snapshot)
    const task = this.queue.then(() => this.write(owned, source))
    this.queue = task.catch(() => {}); return task
  }
  async settle(): Promise<void> { await this.queue }
  edit(change: ProjectChange): Promise<string> {
    const owned = structuredClone(change)
    const task = this.queue.then(async () => {
      if (!record(owned)) throw new Error('Invalid project change')
      const next = structuredClone(this.project)
      let boardId = this.board.id, created = false
      const name = 'name' in owned ? owned.name : undefined
      if (name !== undefined && (typeof name !== 'string' || !name.trim() || name.trim().length > 100)) throw new Error('Use a name between 1 and 100 characters')
      switch (owned.type) {
        case 'create-board':
          boardId = randomUUID(); created = true
          next.boards.push({ id: boardId, name: owned.name.trim(), folderId: owned.folderId }); break
        case 'create-folder':
          next.folders.push({ id: randomUUID(), name: owned.name.trim(), parentId: owned.parentId }); break
        case 'rename-board': case 'move-board': {
          const board = next.boards.find(b => b.id === owned.id)
          if (!board) throw new Error('Unknown board')
          if (owned.type === 'rename-board') board.name = owned.name.trim()
          else board.folderId = owned.folderId
          break
        }
        case 'rename-folder': case 'move-folder': {
          const folder = next.folders.find(f => f.id === owned.id)
          if (!folder) throw new Error('Unknown folder')
          if (owned.type === 'rename-folder') folder.name = owned.name.trim()
          else folder.parentId = owned.parentId
          break
        }
        default: throw new Error('Unsupported project change')
      }
      validateManifest(next)
      if (await optionalText(join(this.root, 'project.json')) !== this.manifestText) throw new Error('Project changed outside Mura; reopen it before organizing boards')
      if (created) {
        await directory(join(this.root, 'boards'))
        await atomicWrite(join(this.root, 'boards', `${boardId}.json`), stableJSON({
          format: 'mura-board', version: 1, id: boardId, elements: [], assets: {}, viewBackgroundColor: '#ffffff',
        }))
      }
      const text = stableJSON(next)
      await atomicWrite(join(this.root, 'project.json'), text)
      this.project = next; this.manifestText = text
      return boardId
    })
    this.queue = task.catch(() => {}); return task
  }
  private async storeImage(file: ImageFile, previous: AssetReference | undefined, source?: ProjectOriginals, deferred?: ProjectOriginals) {
    if (isOriginalURL(file.dataURL)) {
      if (!source || !this.originals) throw new Error('No active project owns this original image')
      const ref = { ...source.reference(file.dataURL, file.mimeType), created: file.created }
      if (source === deferred) {
        await source.cache.verifyOriginal(originalPath(this.root, ref), ref.hash, ref.mimeType)
        return { ref, file: source.file(file.id, ref) }
      }
      // A project copy transfers one authenticated original at a time, not a board-wide base64 snapshot.
      const bytes = await source.bytes(ref)
      if (source !== this.originals) await storeOriginal(originalPath(this.root, ref), bytes, ref.hash)
      return { ref, file: deferred ? deferred.file(file.id, ref) : { ...file, dataURL: `data:${ref.mimeType};base64,${bytes.toString('base64')}` } }
    }
    const prefix = `data:${file.mimeType};base64,`
    if (!file.dataURL.startsWith(prefix)) throw new Error(`Invalid image data: ${file.id}`)
    const encoded = file.dataURL.slice(prefix.length), bytes = Buffer.from(encoded, 'base64')
    if (!bytes.length || bytes.toString('base64') !== encoded) throw new Error(`Invalid image encoding: ${file.id}`)
    const ref = { hash: digest(bytes), mimeType: file.mimeType, created: file.created }, assetPath = originalPath(this.root, ref)
    if (previous?.hash !== ref.hash || previous.mimeType !== ref.mimeType) await storeOriginal(assetPath, bytes, ref.hash)
    if (deferred) await deferred.cache.verifyOriginal(assetPath, ref.hash, ref.mimeType)
    return { ref, file: deferred ? deferred.file(file.id, ref) : file }
  }
  private async write(input: BoardSnapshot, source?: ProjectOriginals) {
    validateSnapshot(input)
    const path = join(this.root, 'boards', `${this.board.id}.json`)
    await directory(join(this.root, 'boards')); await directory(join(this.root, 'assets'))
    if (await optionalText(join(this.root, 'project.json')) !== this.manifestText || await optionalText(path) !== this.boardText) {
      throw new Error('Project changed outside Mura. Save a copy or reopen it before saving; no external edits were overwritten.')
    }
    const elements = input.elements.filter(e => !e.isDeleted)
    const ids = [...new Set(Array.from(allBoardImages(elements), e => e.fileId as string))]
    const sources = ids.map(id => {
      const supplied = Object.hasOwn(input.files, id), previous = Object.hasOwn(this.board.assets, id) ? this.board.assets[id] : undefined
      if (!supplied && !previous) throw new Error(`Image asset was not supplied: ${id}`)
      const file = supplied ? input.files[id] : this.snapshot.files[id]
      if (!record(file) || file.id !== id || typeof file.mimeType !== 'string' || !Object.hasOwn(extensions, file.mimeType) ||
          !Number.isFinite(file.created) || typeof file.dataURL !== 'string') throw new Error(`Invalid image asset: ${id}`)
      return { id, supplied, previous, file }
    })
    const deferred = this.originals && await mediaHeavy(elements, sources, async ({ file }) => {
      if (!isOriginalURL(file.dataURL)) return encodedSize(file.dataURL)
      if (!source) throw new Error('No active project owns this original image')
      return originalSize(originalPath(source.root, source.reference(file.dataURL, file.mimeType)))
    }) ? this.originals : undefined
    const entries: [string, AssetReference][] = [], files: [string, ImageFile][] = []
    for (const { id, supplied, previous, file } of sources) {
      const saved = !supplied && previous && (!deferred || isOriginalURL(file.dataURL))
        ? { ref: previous, file } : await this.storeImage(file, previous, source, deferred)
      entries.push([id, saved.ref]); files.push([id, saved.file])
    }
    // Scene-only updates cannot erase ink. An explicit empty list removes the last layer.
    const annotations = input.annotations ?? this.board.annotations
    const annotationData = annotations === undefined ? {} : { annotations }
    const meshes = await checkMeshRefs(this.root, elements), pdfs = pdfHashes(elements)
    for (const hash of pdfs) await checkPdf(this.root, hash)
    const version = pdfs.length ? 5 : meshes ? 4 : elements.some(hasImageStack) ? 3 : annotations === undefined ? 1 : 2
    const board: BoardFile = { format: 'mura-board', version, ...annotationData, id: this.board.id, elements,
      assets: Object.fromEntries(entries), viewBackgroundColor: input.appState.viewBackgroundColor ?? '#ffffff' }
    const text = stableJSON(board), view = localView(input.appState)
    if (text !== this.boardText) {
      // Neither the new board nor the version about to replace its recovery file may lose an original.
      if (this.originals) await verifyOriginals(this.originals, [
        ...Object.entries(this.snapshot.files).filter(([, file]) => isOriginalURL(file.dataURL)).map(([id]) => this.board.assets[id]),
        ...files.filter(([, file]) => isOriginalURL(file.dataURL)).map(([id]) => board.assets[id]),
      ])
      await directory(join(this.root, '.mura-local'), true)
      if (this.boardText) await atomicWrite(join(this.root, '.mura-local', `${board.id}.previous.json`), this.boardText)
      await atomicWrite(path, text)
      this.boardText = text; this.board = board
    }
    this.snapshot = { elements, ...annotationData, files: Object.fromEntries(files), appState: { ...view, viewBackgroundColor: board.viewBackgroundColor } }
    await directory(this.localRoot, true)
    const viewPath = join(this.localRoot, `${this.project.id}-${board.id}.json`), viewText = stableJSON(view)
    if (await optionalText(viewPath) !== viewText) await atomicWrite(viewPath, viewText)
  }
}

async function createContents(root: string, name: string, localRoot: string, snapshot: BoardSnapshot, prepareAssets?: (root:string)=>Promise<void>, transport?: DesktopOriginals) {
  const id = randomUUID(), boardId = randomUUID()
  const project: ProjectManifest = { format: 'mura-project', version: 1, id, name, boards: [{ id: boardId, name: 'Main board', folderId: null }], folders: [] }
  const manifestText = stableJSON(project)
  await directory(join(root, 'boards'), true); await directory(join(root, 'assets'), true); await directory(join(root, '.mura-local'), true)
  await prepareAssets?.(root)
  await atomicWrite(join(root, '.gitignore'), '/.mura-local/\n.mura-*.tmp\n')
  await atomicWrite(join(root, 'project.json'), manifestText)
  const empty: BoardFile = { format: 'mura-board', version: 1, id: boardId, elements: [], assets: {}, viewBackgroundColor: '#ffffff' }
  const session = new ProjectSession(root, localRoot, project, manifestText, empty, '', { elements: [], files: {}, appState: {} }, undefined, transport?.prepare(root, id))
  // An empty initial document is the only authorized missing board.
  await atomicWrite(join(root, 'boards', `${boardId}.json`), '')
  await session.save(snapshot, transport?.current)
  return session
}
async function publishNew(source: string, destination: string): Promise<void> {
  const info = await lstat(source)
  if (info.isDirectory()) {
    await mkdir(destination)
    for (const name of await readdir(source)) await publishNew(join(source,name),join(destination,name))
  } else if (info.isFile()) {
    // A hard link publishes the staged bytes without another copy. Neither fallback nor link replaces user files.
    try { await link(source,destination) }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'EEXIST') throw error
      await copyFile(source,destination,constants.COPYFILE_EXCL)
    }
  } else throw new Error('Unexpected file in staged project')
}
export async function createProject(root: string, localRoot: string, snapshot: BoardSnapshot, prepareAssets?: (root:string)=>Promise<void>, transport?: DesktopOriginals): Promise<ProjectSession> {
  validateSnapshot(snapshot)
  await directory(root, true)
  root = await realpath(root)
  if ((await readdir(root)).length) throw new Error('Choose an empty folder for a new project; existing files will not be replaced')
  const name = basename(root)
  if (!pdfHashes(snapshot.elements).length && (!transport || !Object.values(snapshot.files).some(file => typeof file?.dataURL === 'string' && isOriginalURL(file.dataURL)))) {
    return createContents(root, name, localRoot, snapshot, prepareAssets, transport)
  }
  // Source checks and mesh/image copies finish in our own empty staging directory before publishing any project file.
  const stage = await mkdtemp(join(root, '.mura-copy-'))
  try {
    const staged = await createContents(stage, name, localRoot, snapshot, prepareAssets, transport)
    if ((await readdir(root)).some(entry => entry !== basename(stage))) throw new Error('The destination is no longer empty; no project files were published')
    for (const entry of await readdir(stage)) {
      if (entry !== 'project.json') await publishNew(join(stage,entry),join(root,entry))
    }
    await publishNew(join(stage,'project.json'),join(root,'project.json'))
    return await openProject(root,localRoot,staged.boardId,transport)
  } finally {
    if (dirname(stage) === root) await rm(stage, {recursive:true, force:true})
  }
}
function selectedBoard(project: ProjectManifest, requested?: string) {
  const id = requested ?? project.boards[0].id
  if (!project.boards.some(b => b.id === id)) throw new Error('Unknown board; open the project folder to select an existing board')
  return id
}
export async function openProject(root: string, localRoot: string, boardId?: string, images?: AssetCache | DesktopOriginals, knownAssets?: Record<string,string>): Promise<ProjectSession> {
  root = await realpath(root)
  const { project, text } = await metadata(root), id = selectedBoard(project, boardId)
  const boardText = await optionalText(join(root, 'boards', `${id}.json`))
  if (boardText === null) throw new Error('Board file is missing')
  const originals = images instanceof DesktopOriginals ? images.prepare(root, project.id) : undefined
  const known = images instanceof DesktopOriginals && originals === images.current ? knownAssets : undefined
  const board = parseBoard(boardText, id), files = await loadAssets(root, board, images instanceof DesktopOriginals ? images.cache : images, originals, known)
  await checkMeshRefs(root, board.elements)
  for (const hash of pdfHashes(board.elements)) await checkPdf(root, hash)
  let view = localView({}), warning: string | undefined
  try {
    const saved = await optionalText(join(localRoot, `${project.id}-${id}.json`))
    if (saved !== null) view = localView(JSON.parse(saved))
  } catch (e) { warning = `Board opened, but local view settings could not be restored: ${String(e)}` }
  return new ProjectSession(root, localRoot, project, text, board, boardText, { elements: board.elements, annotations: board.annotations, files, appState: { ...view, viewBackgroundColor: board.viewBackgroundColor } }, warning, originals)
}
export async function recoverProject(root: string, localRoot: string, boardId?: string, transport?: DesktopOriginals, knownAssets?: Record<string,string>): Promise<ProjectSession> {
  root = await realpath(root)
  const { project } = await metadata(root), id = selectedBoard(project, boardId)
  await directory(join(root, '.mura-local'))
  const previous = (await readSafe(join(root, '.mura-local', `${id}.previous.json`))).toString('utf8')
  const board = parseBoard(previous, id); await loadAssets(root, board, transport?.cache, transport?.prepare(root, project.id))
  await checkMeshRefs(root, board.elements)
  for (const hash of pdfHashes(board.elements)) await readPdf(root, hash)
  const path = join(root, 'boards', `${id}.json`), damaged = await optionalText(path)
  if (damaged !== null) await atomicWrite(join(root, '.mura-local', `${id}.damaged-${randomUUID()}.json`), damaged)
  await atomicWrite(path, previous)
  return openProject(root, localRoot, id, transport, knownAssets)
}

export async function hasRecovery(root: string, boardId?: string): Promise<boolean> {
  try {
    const { project } = await metadata(root), id = selectedBoard(project, boardId)
    await directory(join(root, '.mura-local'))
    parseBoard((await readSafe(join(root, '.mura-local', `${id}.previous.json`))).toString('utf8'), id)
    return true
  } catch { return false }
}
