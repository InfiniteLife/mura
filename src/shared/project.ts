export type SceneElement = Record<string, unknown> & { id: string; type: string }
export interface ImageFile { id: string; mimeType: string; dataURL: string; created: number }
export interface ViewState { scrollX?: number; scrollY?: number; zoom?: { value: number }; theme?: string }
export interface BoardSnapshot {
  elements: readonly SceneElement[]
  files: Record<string, ImageFile>
  appState: ViewState & { viewBackgroundColor?: string }
}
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
  warning?: string
}
