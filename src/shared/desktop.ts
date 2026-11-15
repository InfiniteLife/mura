import type { BoardSnapshot, ProjectDocument } from './project'

export interface DesktopApi {
  getVersion(): Promise<string>
  restoreProject(): Promise<ProjectDocument | null>
  createProject(snapshot: BoardSnapshot): Promise<ProjectDocument | null>
  openProject(): Promise<ProjectDocument | null>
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
