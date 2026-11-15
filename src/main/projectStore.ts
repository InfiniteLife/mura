import { createHash, randomUUID } from 'node:crypto'
import { lstat, mkdir, open, readFile, readdir, realpath, rename, rm } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import type { BoardSnapshot, ImageFile, ProjectDocument, ProjectManifest } from '../shared/project'
import { extensions, localView, record, stableJSON, validateBoard, validateManifest, validateSnapshot, type AssetReference, type BoardFile } from './projectFormat'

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
export async function atomicWrite(path: string, data: string | Buffer) {
  // Same-directory replacement: incomplete writes never replace the last good file.
  const temp = join(dirname(path), `.mura-${randomUUID()}.tmp`)
  const handle = await open(temp, 'wx')
  try {
    await handle.writeFile(data); await handle.sync(); await handle.close()
    await rename(temp, path)
  } finally { await handle.close(); await rm(temp, { force: true }) }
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
async function loadAssets(root: string, board: BoardFile): Promise<Record<string, ImageFile>> {
  const entries: [string, ImageFile][] = []
  for (const [id, asset] of Object.entries(board.assets)) {
    let bytes: Buffer
    try { bytes = await readSafe(join(root, 'assets', `${asset.hash}.${extensions[asset.mimeType]}`)) }
    catch (error) { throw new Error(`Could not read asset ${asset.hash}: ${String(error)}`) }
    if (digest(bytes) !== asset.hash) throw new Error(`Asset integrity check failed: ${asset.hash}`)
    entries.push([id, { id, mimeType: asset.mimeType, created: asset.created, dataURL: `data:${asset.mimeType};base64,${bytes.toString('base64')}` }])
  }
  return Object.fromEntries(entries)
}

export class ProjectSession {
  readonly token = randomUUID()
  private queue: Promise<unknown> = Promise.resolve()
  private warning?: string
  constructor(readonly root: string, private localRoot: string, readonly project: ProjectManifest,
    private manifestText: string, private board: BoardFile, private boardText: string,
    private snapshot: BoardSnapshot, warning?: string) { this.warning = warning }
  document(): ProjectDocument {
    return structuredClone({ token: this.token, root: this.root, project: this.project, boardId: this.board.id, snapshot: this.snapshot, warning: this.warning })
  }
  save(snapshot: BoardSnapshot): Promise<void> {
    const owned = structuredClone(snapshot)
    const task = this.queue.then(() => this.write(owned))
    this.queue = task.catch(() => {}); return task
  }
  async settle(): Promise<void> { await this.queue }
  private async write(input: BoardSnapshot) {
    validateSnapshot(input)
    const path = join(this.root, 'boards', `${this.board.id}.json`)
    await directory(join(this.root, 'boards')); await directory(join(this.root, 'assets'))
    if (await optionalText(join(this.root, 'project.json')) !== this.manifestText || await optionalText(path) !== this.boardText) {
      throw new Error('Project changed outside Mura. Save a copy or reopen it before saving; no external edits were overwritten.')
    }
    const elements = input.elements.filter(e => !e.isDeleted)
    const ids = new Set(elements.filter(e => e.type === 'image').map(e => e.fileId as string))
    const entries: [string, AssetReference][] = [], files: [string, ImageFile][] = []
    for (const id of ids) {
      const incoming = Object.hasOwn(input.files, id) ? input.files[id] : undefined
      const previous = Object.hasOwn(this.board.assets, id) ? this.board.assets[id] : undefined
      if (!incoming) {
        if (!previous) throw new Error(`Image asset was not supplied: ${id}`)
        entries.push([id, previous]); files.push([id, this.snapshot.files[id]]); continue
      }
      if (!record(incoming) || incoming.id !== id || !Object.hasOwn(extensions, incoming.mimeType) || !Number.isFinite(incoming.created)) throw new Error(`Invalid image asset: ${id}`)
      const prefix = `data:${incoming.mimeType};base64,`
      if (typeof incoming.dataURL !== 'string' || !incoming.dataURL.startsWith(prefix)) throw new Error(`Invalid image data: ${id}`)
      const encoded = incoming.dataURL.slice(prefix.length), bytes = Buffer.from(encoded, 'base64')
      if (!bytes.length || bytes.toString('base64') !== encoded) throw new Error(`Invalid image encoding: ${id}`)
      const hash = digest(bytes), assetPath = join(this.root, 'assets', `${hash}.${extensions[incoming.mimeType]}`)
      if (previous?.hash !== hash || previous.mimeType !== incoming.mimeType) {
        try {
          const existing = await readSafe(assetPath)
          if (digest(existing) !== hash) throw new Error(`Existing asset is damaged: ${hash}`)
        } catch (e) {
          if (!missing(e)) throw e
          await atomicWrite(assetPath, bytes)
        }
      }
      entries.push([id, { hash, mimeType: incoming.mimeType, created: incoming.created }]); files.push([id, incoming])
    }
    const board: BoardFile = { format: 'mura-board', version: 1, id: this.board.id, elements,
      assets: Object.fromEntries(entries), viewBackgroundColor: input.appState.viewBackgroundColor ?? '#ffffff' }
    const text = stableJSON(board), view = localView(input.appState)
    if (text !== this.boardText) {
      await directory(join(this.root, '.mura-local'), true)
      if (this.boardText) await atomicWrite(join(this.root, '.mura-local', `${board.id}.previous.json`), this.boardText)
      await atomicWrite(path, text)
      this.boardText = text; this.board = board
    }
    this.snapshot = { elements, files: Object.fromEntries(files), appState: { ...view, viewBackgroundColor: board.viewBackgroundColor } }
    await directory(this.localRoot, true)
    const viewPath = join(this.localRoot, `${this.project.id}-${board.id}.json`), viewText = stableJSON(view)
    if (await optionalText(viewPath) !== viewText) await atomicWrite(viewPath, viewText)
  }
}

export async function createProject(root: string, localRoot: string, snapshot: BoardSnapshot): Promise<ProjectSession> {
  validateSnapshot(snapshot)
  await directory(root, true)
  root = await realpath(root)
  if ((await readdir(root)).length) throw new Error('Choose an empty folder for a new project; existing files will not be replaced')
  const id = randomUUID(), boardId = randomUUID()
  const project: ProjectManifest = { format: 'mura-project', version: 1, id, name: basename(root), boards: [{ id: boardId, name: 'Main board', folderId: null }], folders: [] }
  const manifestText = stableJSON(project)
  await directory(join(root, 'boards'), true); await directory(join(root, 'assets'), true); await directory(join(root, '.mura-local'), true)
  await atomicWrite(join(root, '.gitignore'), '/.mura-local/\n.mura-*.tmp\n')
  await atomicWrite(join(root, 'project.json'), manifestText)
  const empty: BoardFile = { format: 'mura-board', version: 1, id: boardId, elements: [], assets: {}, viewBackgroundColor: '#ffffff' }
  const session = new ProjectSession(root, localRoot, project, manifestText, empty, '', { elements: [], files: {}, appState: {} })
  // An empty initial document is the only authorized missing board.
  await atomicWrite(join(root, 'boards', `${boardId}.json`), '')
  await session.save(snapshot)
  return session
}
export async function openProject(root: string, localRoot: string): Promise<ProjectSession> {
  root = await realpath(root)
  const { project, text } = await metadata(root), id = project.boards[0].id
  const boardText = await optionalText(join(root, 'boards', `${id}.json`))
  if (boardText === null) throw new Error('Board file is missing')
  const board = parseBoard(boardText, id), files = await loadAssets(root, board)
  let view = localView({}), warning: string | undefined
  try {
    const saved = await optionalText(join(localRoot, `${project.id}-${id}.json`))
    if (saved !== null) view = localView(JSON.parse(saved))
  } catch (e) { warning = `Board opened, but local view settings could not be restored: ${String(e)}` }
  return new ProjectSession(root, localRoot, project, text, board, boardText, { elements: board.elements, files, appState: { ...view, viewBackgroundColor: board.viewBackgroundColor } }, warning)
}
export async function recoverProject(root: string, localRoot: string): Promise<ProjectSession> {
  root = await realpath(root)
  const { project } = await metadata(root), id = project.boards[0].id
  await directory(join(root, '.mura-local'))
  const previous = (await readSafe(join(root, '.mura-local', `${id}.previous.json`))).toString('utf8')
  const board = parseBoard(previous, id); await loadAssets(root, board)
  const path = join(root, 'boards', `${id}.json`), damaged = await optionalText(path)
  if (damaged !== null) await atomicWrite(join(root, '.mura-local', `${id}.damaged-${randomUUID()}.json`), damaged)
  await atomicWrite(path, previous)
  return openProject(root, localRoot)
}

export async function hasRecovery(root: string): Promise<boolean> {
  try {
    const { project } = await metadata(root), id = project.boards[0].id
    await directory(join(root, '.mura-local'))
    parseBoard((await readSafe(join(root, '.mura-local', `${id}.previous.json`))).toString('utf8'), id)
    return true
  } catch { return false }
}
