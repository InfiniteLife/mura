import { boardZoom, type BoardSnapshot, type ProjectManifest, type SceneElement, type ViewState } from '../shared/project'
import { allBoardImages, hasImageStack, stackVersions } from '../shared/imageStack'
import { meshCard, validateMeshCard } from '../shared/mesh'
import { pdfCard, pdfHashes } from '../shared/pdf'

export interface AssetReference { hash: string; mimeType: string; created: number }
export interface BoardFile {
  format: 'mura-board'; version: 1 | 2 | 3 | 4 | 5; id: string
  annotations?: BoardSnapshot['annotations']
  elements: readonly SceneElement[]
  assets: Record<string, AssetReference>
  viewBackgroundColor: string
}
export const extensions: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' }
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/
const types = new Set(['rectangle', 'diamond', 'ellipse', 'text', 'arrow', 'line', 'freedraw', 'image', 'frame', 'magicframe', 'embeddable', 'iframe'])
export const record = (value: unknown): value is Record<string, any> => !!value && typeof value === 'object' && !Array.isArray(value)
function requireValue(ok: unknown, message: string): asserts ok { if (!ok) throw new Error(message) }
const point = (value: unknown) => Array.isArray(value) && value.length === 2 && value.every(Number.isFinite)

export function stableJSON(value: unknown): string {
  return JSON.stringify(value, (_key, item) => {
    if (typeof item === 'number' && !Number.isFinite(item)) throw new Error('Cannot save non-finite numbers')
    return record(item) ? Object.fromEntries(Object.keys(item).sort().map(key => [key, item[key]])) : item
  }, 2) + '\n'
}
export function validateManifest(value: unknown): asserts value is ProjectManifest {
  requireValue(record(value) && value.format === 'mura-project', 'Not a Mura project')
  requireValue(value.version === 1, 'Unsupported project version; use a compatible Mura version')
  requireValue(typeof value.id === 'string' && uuid.test(value.id) && typeof value.name === 'string', 'Invalid project identity')
  requireValue(Array.isArray(value.boards) && value.boards.length > 0 && Array.isArray(value.folders), 'Invalid project boards/folders')
  const ids = new Set<string>()
  for (const board of value.boards) {
    requireValue(record(board) && typeof board.id === 'string' && uuid.test(board.id) && !ids.has(board.id) && typeof board.name === 'string', 'Invalid or duplicate board identity')
    ids.add(board.id)
    requireValue(board.folderId === null || typeof board.folderId === 'string', 'Invalid board folder')
  }
  const folders = new Map<string, string | null>()
  for (const folder of value.folders) {
    requireValue(record(folder) && typeof folder.id === 'string' && uuid.test(folder.id) && !folders.has(folder.id) && typeof folder.name === 'string', 'Invalid folder identity')
    requireValue(folder.parentId === null || typeof folder.parentId === 'string', 'Invalid folder parent')
    folders.set(folder.id, folder.parentId)
  }
  for (const [id] of folders) {
    const visited = new Set<string>(); let parent: string | null = id
    while (parent !== null) {
      requireValue(folders.has(parent) && !visited.has(parent), 'Invalid folder tree')
      visited.add(parent); parent = folders.get(parent)!
    }
  }
  for (const board of value.boards) requireValue(board.folderId === null || folders.has(board.folderId), 'Unknown board folder')
}
export function validateElements(value: unknown, archived = false): asserts value is SceneElement[] {
  requireValue(Array.isArray(value), 'Invalid board elements')
  const ids = new Set<string>()
  for (const e of value) {
    requireValue(record(e) && typeof e.id === 'string' && e.id.length > 0 && e.id.length <= 256 && !ids.has(e.id) && types.has(e.type), 'Invalid or duplicate board element')
    ids.add(e.id)
    validateMeshCard(e)
    pdfCard(e as SceneElement)
    const versions = stackVersions(e as SceneElement)
    if (versions.length) validateElements(versions, true)
    for (const key of ['x', 'y', 'width', 'height', 'angle']) requireValue(typeof e[key] === 'number' && Number.isFinite(e[key]), `Invalid board element ${key}`)
    requireValue(e.width >= 0 && e.height >= 0, 'Invalid board element size')
    // Validate structures consumed by upstream restore/render without dropping extension fields.
    for (const key of ['groupIds', 'boundElementIds']) requireValue(e[key] == null || (Array.isArray(e[key]) && e[key].every((id: unknown) => typeof id === 'string')), `Invalid board element ${key}`)
    requireValue(e.boundElements == null || (Array.isArray(e.boundElements) && e.boundElements.every((b: unknown) => record(b) && typeof b.id === 'string' && ['text', 'arrow'].includes(b.type))), 'Invalid board element boundElements')
    for (const key of ['frameId', 'containerId', 'index', 'link', 'strokeColor', 'backgroundColor', 'fillStyle', 'strokeStyle', 'name', 'originalText', 'textAlign', 'verticalAlign', 'status', 'startArrowhead', 'endArrowhead']) requireValue(e[key] == null || typeof e[key] === 'string', `Invalid board element ${key}`)
    for (const key of ['version', 'versionNonce', 'seed', 'updated', 'strokeWidth', 'roughness', 'opacity', 'fontSize', 'fontFamily', 'lineHeight']) requireValue(e[key] == null || Number.isFinite(e[key]), `Invalid board element ${key}`)
    for (const key of ['isDeleted', 'locked', 'autoResize', 'simulatePressure', 'elbowed', 'startIsSpecial', 'endIsSpecial']) requireValue(e[key] == null || typeof e[key] === 'boolean', `Invalid board element ${key}`)
    requireValue(e.roundness == null || (record(e.roundness) && Number.isFinite(e.roundness.type) && (e.roundness.value == null || Number.isFinite(e.roundness.value))), 'Invalid board element roundness')
    if (e.type === 'text') {
      requireValue(typeof e.text === 'string' && (!('font' in e) || typeof e.font === 'string'), 'Invalid text element')
      for (const key of ['fontSize', 'lineHeight']) requireValue(e[key] == null || e[key] > 0, `Invalid text element ${key}`)
    }
    if (['line', 'arrow', 'freedraw'].includes(e.type)) requireValue(Array.isArray(e.points) && e.points.every(point), 'Invalid drawing points')
    if (e.type === 'freedraw') requireValue(e.pressures == null || (Array.isArray(e.pressures) && e.pressures.every(Number.isFinite)), 'Invalid drawing pressures')
    if (e.type === 'line' || e.type === 'arrow') {
      for (const key of ['startBinding', 'endBinding']) {
        const b = e[key]
        requireValue(b == null || (record(b) && typeof b.elementId === 'string' && Number.isFinite(b.focus) && Number.isFinite(b.gap) && (b.fixedPoint == null || point(b.fixedPoint))), `Invalid arrow ${key}`)
      }
      requireValue(e.fixedSegments == null || (Array.isArray(e.fixedSegments) && e.fixedSegments.every((s: unknown) => record(s) && Number.isInteger(s.index) && point(s.start) && point(s.end))), 'Invalid arrow fixedSegments')
    }
    if (e.type === 'image') {
      // Live scene elements go through SDK restore; archived snapshots are promoted directly.
      if (archived) {
        requireValue(Number.isSafeInteger(e.version) && e.version >= 1 && Array.isArray(e.scale) && Array.isArray(e.groupIds) &&
          e.isDeleted === false && typeof e.locked === 'boolean' && ['pending', 'saved', 'error'].includes(e.status) &&
          ['strokeColor', 'backgroundColor', 'fillStyle', 'strokeStyle'].every(key => typeof e[key] === 'string') &&
          ['versionNonce', 'updated', 'seed', 'strokeWidth', 'roughness', 'opacity'].every(key => Number.isFinite(e[key])),
        'Invalid archived image snapshot; required image properties are missing or invalid')
      }
      requireValue(typeof e.fileId === 'string' && e.fileId.length > 0, 'Image is missing its asset identity')
      requireValue(e.scale == null || (point(e.scale) && e.scale.every((n: number) => n === -1 || n === 1)), 'Invalid image scale')
      requireValue(e.crop == null || (record(e.crop) && ['x', 'y', 'width', 'height', 'naturalWidth', 'naturalHeight'].every(key => Number.isFinite(e.crop[key])) && e.crop.width > 0 && e.crop.height > 0 && e.crop.naturalWidth > 0 && e.crop.naturalHeight > 0), 'Invalid image crop')
    }
  }
}
export function validateSnapshot(value: unknown): asserts value is BoardSnapshot {
  requireValue(record(value) && record(value.files) && record(value.appState), 'Invalid board snapshot')
  validateElements(value.elements)
  if (value.annotations !== undefined) validateAnnotations(value.annotations)
  requireValue(value.appState.viewBackgroundColor === undefined || typeof value.appState.viewBackgroundColor === 'string', 'Invalid board background')
  localView(value.appState)
}
function validateAnnotations(value: unknown) {
  requireValue(Array.isArray(value), 'Invalid annotation layers')
  const ids = new Set<string>()
  function identity(id: unknown) {
    requireValue(typeof id === 'string' && id.length > 0 && id.length <= 256 && !ids.has(id), 'Invalid or duplicate annotation identity')
    ids.add(id)
  }
  for (const layer of value) {
    requireValue(record(layer) && typeof layer.name === 'string' && layer.name.trim() && layer.name.length <= 100 &&
      typeof layer.hidden === 'boolean' && typeof layer.locked === 'boolean' && Array.isArray(layer.strokes), 'Invalid annotation layer')
    identity(layer.id)
    for (const stroke of layer.strokes) {
      requireValue(record(stroke) && typeof stroke.color === 'string' && /^#[0-9a-f]{6}$/i.test(stroke.color) &&
        Number.isFinite(stroke.width) && stroke.width > 0 && stroke.width <= 100 &&
        Array.isArray(stroke.points) && stroke.points.length > 0 && stroke.points.every(point), 'Invalid annotation stroke')
      identity(stroke.id)
    }
  }
}
export function validateBoard(value: unknown, id: string): asserts value is BoardFile {
  requireValue(record(value) && value.format === 'mura-board' && [1, 2, 3, 4, 5].includes(value.version) && value.id === id, 'Invalid board format, version or identity')
  if (value.version === 2 || value.annotations !== undefined) validateAnnotations(value.annotations)
  validateElements(value.elements)
  requireValue(value.version >= 3 || !value.elements.some(hasImageStack), 'Image stacks require board version 3 or later')
  requireValue(value.version >= 4 || !Array.from(allBoardImages(value.elements)).some(meshCard), 'Mesh cards require board version 4 or later')
  requireValue(value.version >= 5 || !pdfHashes(value.elements).length, 'PDF cards require board version 5')
  requireValue(record(value.assets) && typeof value.viewBackgroundColor === 'string', 'Invalid board asset references')
  for (const asset of Object.values(value.assets)) {
    requireValue(record(asset) && typeof asset.hash === 'string' && /^[a-f0-9]{64}$/.test(asset.hash) && Object.hasOwn(extensions, asset.mimeType) && Number.isFinite(asset.created), 'Invalid asset reference')
  }
  for (const e of allBoardImages(value.elements)) requireValue(Object.hasOwn(value.assets, e.fileId as string), `Board image asset is missing: ${e.fileId}`)
}
export function localView(state: ViewState): Required<ViewState> {
  const view = { scrollX: state.scrollX ?? 0, scrollY: state.scrollY ?? 0, zoom: state.zoom ?? { value: 1 }, theme: state.theme ?? 'dark' }
  requireValue(Number.isFinite(view.scrollX) && Number.isFinite(view.scrollY) && record(view.zoom) && Number.isFinite(view.zoom.value) && view.zoom.value >= boardZoom.min && view.zoom.value <= boardZoom.max && ['dark', 'light'].includes(view.theme), 'Invalid local view settings')
  return view
}
