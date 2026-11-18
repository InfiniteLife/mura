import type { BoardSnapshot, ImageFile, ProjectDocument } from '../shared/project'
import { defaultCacheSettings, type CacheSettings } from '../shared/cacheSettings'
import { allBoardImages } from '../shared/imageStack'

type Entry = { file: ImageFile; version?: string; bytes: number }
const same = (a: ImageFile | undefined, b: ImageFile) => a?.dataURL === b.dataURL && a.mimeType === b.mimeType && a.created === b.created
function decodedSizes(snapshot: BoardSnapshot) {
  const sizes = new Map<string, number>()
  for (const element of allBoardImages(snapshot.elements)) {
    if (typeof element.fileId !== 'string') continue
    const data = element.customData as { sourceWidth?: number; sourceHeight?: number } | undefined
    const width = data?.sourceWidth, height = data?.sourceHeight
    // Estimate decoded CPU/GPU copies, not just compressed bytes.
    if (typeof width === 'number' && typeof height === 'number' && width > 0 && height > 0 && Number.isFinite(width * height)) sizes.set(element.fileId, width * height * 8)
  }
  return sizes
}

export class SceneCache {
  private project = ''
  private boards = new Set<string>()
  private entries = new Map<string, Entry>()
  constructor(private maxBytes = defaultCacheSettings.imageMemoryMiB * 1024 * 1024, private maxBoards = defaultCacheSettings.boardCount) {}
  configure(settings: CacheSettings) { this.maxBytes = settings.imageMemoryMiB * 1024 * 1024; this.maxBoards = settings.boardCount }
  get stats() { return { estimatedBytes: [...this.entries.values()].reduce((sum, entry) => sum + entry.bytes, 0) } }
  clear() { this.project = ''; this.boards.clear(); this.entries.clear() }
  knownAssets(files: Record<string, ImageFile>): Record<string, string> {
    return Object.fromEntries([...this.entries].filter(([id, entry]) => entry.version && Number.isFinite(entry.bytes) && same(files[id], entry.file))
      .map(([id, entry]) => [id, entry.version!]))
  }
  prepare(document: ProjectDocument, resident: BoardSnapshot) {
    const project = JSON.stringify([document.root, document.project.id]), sameProject = this.project === project
    const files: Record<string, ImageFile> = Object.assign(Object.create(null), document.snapshot.files)
    for (const element of allBoardImages(document.snapshot.elements)) {
      if (typeof element.fileId !== 'string' || files[element.fileId]) continue
      const cached = this.entries.get(element.fileId), version = document.assetVersions?.[element.fileId]
      if (!sameProject || !cached || !version || cached.version !== version) throw new Error(`Missing cached image: ${element.fileId}. Reopen the project.`)
      files[element.fileId] = cached.file
    }
    const snapshot = { ...document.snapshot, files }
    const targetSizes = decodedSizes(snapshot), residentSizes = decodedSizes(resident)
    const target = new Map(Object.entries(files).map(([id, file]) => [id, { file, version: document.assetVersions?.[id], bytes: file.dataURL.length * 2 + (targetSizes.get(id) ?? Infinity) }]))
    let reuseEditor = sameProject
    const retained = new Map<string, Entry>()
    // Account for imports made since the last switch as well as previously retained images.
    for (const [id, file] of Object.entries(resident.files)) {
      const previous = this.entries.get(id)
      retained.set(id, previous && same(previous.file, file) ? previous : { file, bytes: file.dataURL.length * 2 + (residentSizes.get(id) ?? Infinity) })
      if (files[id] && !same(file, files[id])) reuseEditor = false
    }
    for (const [id, entry] of target) retained.set(id, entry)
    const boards = new Set([...this.boards, document.boardId])
    if (boards.size > this.maxBoards || [...retained.values()].reduce((sum, entry) => sum + entry.bytes, 0) > this.maxBytes) reuseEditor = false
    // The SDK cannot selectively evict images; remounting releases the whole inactive working set.
    this.entries = reuseEditor ? retained : target
    this.boards = reuseEditor ? boards : new Set([document.boardId]); this.project = project
    return { document: { ...document, snapshot }, reuseEditor }
  }
}
