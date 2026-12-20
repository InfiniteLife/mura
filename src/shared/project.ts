export type SceneElement = Record<string, unknown> & { id: string; type: string }
export interface ImageFile { id: string; mimeType: string; dataURL: string; created: number }
export const boardZoom = { min: 0.01, max: 30 } as const
export interface ViewState { scrollX?: number; scrollY?: number; zoom?: { value: number }; theme?: string }
export interface BoardSnapshot {
  annotations?: AnnotationLayer[]
  elements: readonly SceneElement[]
  files: Record<string, ImageFile>
  appState: ViewState & { viewBackgroundColor?: string }
}
export interface AnnotationStroke { id: string; color: string; width: number; points: [number, number][] }
export interface AnnotationLayer { id: string; name: string; hidden: boolean; locked: boolean; strokes: AnnotationStroke[] }
export interface ProjectManifest {
  format: 'mura-project'
  version: 1
  id: string
  name: string
  boards: { id: string; name: string; folderId: string | null }[]
  folders: { id: string; name: string; parentId: string | null }[]
}
export interface ProjectDocument {
  token: string
  root: string
  project: ProjectManifest
  boardId: string
  snapshot: BoardSnapshot
  // Exact asset versions allow tab switches to omit files already held by the renderer.
  assetVersions?: Record<string, string>
  warning?: string
}
export type ProjectChange =
  | { type: 'create-board'; name: string; folderId: string | null }
  | { type: 'create-folder'; name: string; parentId: string | null }
  | { type: 'rename-board'; id: string; name: string }
  | { type: 'rename-folder'; id: string; name: string }
  | { type: 'move-board'; id: string; folderId: string | null }
  | { type: 'move-folder'; id: string; parentId: string | null }
