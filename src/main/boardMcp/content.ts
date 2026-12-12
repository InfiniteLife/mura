import { randomUUID } from 'node:crypto'
import { lstat, open } from 'node:fs/promises'
import { join } from 'node:path'
import type { ImageFile, ProjectManifest, SceneElement } from '../../shared/project'
import type { BoardPreview, ReadBoard, Region } from '../../shared/boardMcp'
import { record, type BoardFile } from '../projectFormat'
import type { ProjectOriginals } from '../projectOriginals'
import { imageMime } from '../generation/images'
import { tripoImageSize } from '../tripo/imageSize'

function page<T>(list: T[], { offset = 0, limit = 30 }: { offset?: number; limit?: number }) {
  return { total: list.length, items: list.slice(offset, offset + limit),
    nextOffset: offset + limit < list.length ? offset + limit : undefined }
}

export function listBoards(project: ProjectManifest, query: { offset?: number; limit?: number }) {
  const folders = new Map(project.folders.map(f => [f.id, f]))
  const result = page(project.boards, query)
  return { ...result, project: project.name, projectId: project.id, items: result.items.map(b => {
    const path = []
    for (let id = b.folderId; id; id = folders.get(id)!.parentId) path.push(folders.get(id)!.name)
    return { id: b.id, name: b.name, folders: path.reverse() }
  }) }
}

// Include negative linear points and rotations when matching a rectangular search.
function bounds(e: SceneElement): Region {
  let x = Number(e.x), y = Number(e.y), width = Number(e.width), height = Number(e.height)
  if (['line', 'arrow', 'freedraw'].includes(e.type) && Array.isArray(e.points) && e.points.length) {
    let left = 0, right = 0, top = 0, bottom = 0
    for (const [px, py] of e.points) {
      left = Math.min(left, px); right = Math.max(right, px)
      top = Math.min(top, py); bottom = Math.max(bottom, py)
    }
    x += left; y += top; width = right - left; height = bottom - top
  }
  const c = Math.abs(Math.cos(Number(e.angle))), s = Math.abs(Math.sin(Number(e.angle)))
  const w = width * c + height * s, h = width * s + height * c
  const left = Math.floor(x + (width - w) / 2), top = Math.floor(y + (height - h) / 2)
  return { x: left, y: top, width: Math.max(1, Math.ceil(x + (width + w) / 2) - left),
    height: Math.max(1, Math.ceil(y + (height + h) / 2) - top) }
}

export function batchOf(e: SceneElement) {
  const id = record(e.customData) && e.customData.muraFeedBatch
  return typeof id === 'string' && id.length <= 96 ? id : undefined
}

function select(board: BoardFile, query: { batch?: string; region?: Region; ids?: string[] }) {
  const r = query.region, ids = new Set(query.ids)
  const elements = board.elements.filter(e => {
    if (e.isDeleted || (ids.size && !ids.has(e.id)) || (query.batch !== undefined && query.batch !== batchOf(e))) return false
    if (!r) return true
    const b = bounds(e)
    return b.x < r.x + r.width && b.y < r.y + r.height && b.x + b.width > r.x && b.y + b.height > r.y
  })
  if (ids.size && elements.length !== ids.size) throw Error('Item missing from the saved selection. Refresh read_board.')
  return elements
}

function label(e: SceneElement) {
  const data = record(e.customData) ? e.customData : {}
  const kind = data.muraMesh ? 'mesh' : data.muraPdf ? 'pdf' : data.muraGenerator ? 'generator'
    : data.muraTripoNode ? 'tripo' : data.muraStack ? 'stack' : e.type
  const text = e.type === 'text' ? e.text : data.name ?? e.name
  return { kind, text: typeof text === 'string' ? text : '' }
}

export function readBoard(board: BoardFile, query: ReadBoard) {
  const elements = select(board, query), search = query.search?.toLowerCase()
  const counts: Record<string, number> = {}
  const matches = elements.filter(e => {
    const { kind, text } = label(e)
    counts[kind] = (counts[kind] || 0) + 1
    return !search || text.toLowerCase().includes(search)
  })
  // Old boards have no section schema. Keep scene order and fall back to ordinary
  // text on boards without headings, or to image names on reference-only boards.
  const outline = query.mode ? query.mode === 'outline' : !search && !query.ids && !query.batch && !query.region
  let rows = matches
  if (outline) {
    rows = matches.filter(e => (e.type === 'text' && Number(e.fontSize) >= 26) || e.type === 'frame')
    if (!rows.length) rows = matches.filter(e => label(e).text)
    if (!rows.length) rows = matches
  }
  const result = page(rows, { offset: query.offset, limit: query.limit ?? (outline ? 50 : 20) })
  return { board: board.id, source: 'saved', counts, ...result, items: result.items.map(e => {
    const { kind, text } = label(e), max = outline ? 120 : query.ids ? 4000 : 600
    const index = search ? Math.max(0, text.toLowerCase().indexOf(search) - 60) : 0
    return { id: e.id, kind, text: text ? text.slice(index, index + max) : undefined,
      truncated: text.length > max || undefined, bounds: bounds(e), batch: outline ? undefined : batchOf(e),
      from: record(e.startBinding) ? e.startBinding.elementId : undefined,
      to: record(e.endBinding) ? e.endBinding.elementId : undefined, locked: e.locked || undefined }
  }) }
}

// Bound both compressed data and decoded pixels before sending anything to Chromium.
function imageBudget() {
  let bytes = 48 * 1024 ** 2, pixels = 64 * 1024 ** 2
  return {
    remaining: () => bytes,
    file(data: Buffer, id: string): ImageFile {
      const mimeType = imageMime(data), [w, h] = tripoImageSize(data, mimeType)
      bytes -= data.length; pixels -= w * h
      if (!w || !h || w > 8192 || h > 8192 || bytes < 0 || pixels < 0)
        throw Error('Use fewer or smaller images (8192 per edge, 48 MiB and 64 Mi pixels total).')
      return { id, mimeType, dataURL: 'data:' + mimeType + ';base64,' + data.toString('base64'), created: Date.now() }
    },
  }
}

export async function importFiles(inbox: string, images: { file: string }[]) {
  const files = [], budget = imageBudget()
  if (!(await lstat(inbox)).isDirectory()) throw Error('The image inbox must be a regular directory.')
  for (const { file } of images) {
    const path = join(inbox, file), stat = await lstat(path)
    if (!stat.isFile() || stat.nlink !== 1 || stat.size > budget.remaining()) throw Error('Expected a regular inbox image within 48 MiB total.')
    const handle = await open(path, 'r')
    try {
      const current = await handle.stat()
      if (current.ino !== stat.ino || current.dev !== stat.dev || current.size !== stat.size) throw Error('Inbox image changed during import.')
      const data = Buffer.alloc(stat.size)
      if ((await handle.read(data)).bytesRead !== data.length) throw Error('Incomplete inbox image.')
      files.push(budget.file(data, randomUUID()))
    } finally { await handle.close() }
  }
  return files
}

export async function preparePreview(board: BoardFile, originals: ProjectOriginals,
  query: { region?: Region; ids?: string[]; batch?: string }): Promise<BoardPreview> {
  const elements = select(board, query)
  if (!elements.length) throw Error('No saved items here. Check read_board.')
  const ids = new Set(elements.filter(e => e.type === 'image').map(e => e.fileId as string))
  if (elements.length > 500 || ids.size > 16) throw Error('Select a smaller region or specific IDs (up to 16 images and 500 items).')
  const budget = imageBudget(), files = []
  for (const id of ids) files.push(budget.file(await originals.bytes(board.assets[id], budget.remaining()), id))
  return { kind: 'preview', elements, files, background: board.viewBackgroundColor, region: query.region }
}
