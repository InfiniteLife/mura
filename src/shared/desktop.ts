import type { BoardSnapshot, ProjectChange, ProjectDocument } from './project'
import type { CacheSettings } from './cacheSettings'

export interface DesktopApi {
  getVersion(): Promise<string>
  getCacheSettings(): Promise<{ settings: CacheSettings; warning?: string }>
  setCacheSettings(settings: CacheSettings): Promise<CacheSettings>
  restoreProject(): Promise<ProjectDocument | null>
  createProject(snapshot: BoardSnapshot): Promise<ProjectDocument | null>
  openProject(): Promise<ProjectDocument | null>
  switchBoard(token: string, id: string, knownAssets?: Record<string, string>): Promise<ProjectDocument>
  editProject(token: string, change: ProjectChange): Promise<ProjectDocument>
  saveProject(token: string, snapshot: BoardSnapshot): Promise<void>
  confirmDiscard(reason: 'unsaved' | 'save-failed'): Promise<boolean>
  onCloseRequested(callback: () => void): () => void
  finishClose(close: boolean): Promise<void>
}

declare global {
  interface Window {
    desktop: DesktopApi
  }
}
