import type { BoardSnapshot, ImageFile, ProjectChange, ProjectDocument } from './project'
import type { CacheSettings } from './cacheSettings'
import type { ToolSettings } from './toolSettings'
import type { ImageSelection } from './imageClipboard'
import type { BoardReply, BoardRequest, Sharing } from './boardMcp'
import type { ComfySetupState } from './comfySetup'
import type { ComfyInstallation, ComfyStatus, ComfyWorkflow, GenerationJob, GenerationRequest, GenerationSettings, SavedWorkflow, WorkflowImport, WorkflowSummary } from './generation'

export interface DesktopApi {
  mcp: {
    settings(token: string, mode?: Sharing): Promise<{ mode: Sharing; script: string }>
    onRequest(callback: (request: BoardRequest) => void): () => void
    valid(id: string): Promise<boolean>
    reply(id: string, reply: BoardReply): Promise<void>
  }
  tripo: import('./tripo').TripoApi
  mesh: import('./mesh').MeshApi
  pdf: {
    store(token: string | null, bytes: Uint8Array): Promise<string>
    read(token: string | null, hash: string): Promise<Uint8Array>
    check(token: string | null, hash: string): Promise<void>
  }
  getVersion(): Promise<string>
  copyImageFiles(selection: ImageSelection): Promise<void>
  copyFileLocation(token: string, kind: 'image' | 'mesh' | 'pdf', id: string, format: 'uri' | 'path'): Promise<void>
  getCacheSettings(): Promise<{ settings: CacheSettings; warning?: string }>
  setCacheSettings(settings: CacheSettings): Promise<CacheSettings>
  getToolSettings(): Promise<{ settings: ToolSettings; warning?: string }>
  setToolSettings(settings: ToolSettings): Promise<ToolSettings>
  getGenerationSettings(): Promise<{ settings: GenerationSettings; warning?: string }>
  setGenerationSettings(settings: GenerationSettings): Promise<GenerationSettings>
  startLocalComfy(): Promise<ComfyStatus>
  listComfyInstallations(): Promise<ComfyInstallation[]>
  chooseComfyInstallation(): Promise<ComfyInstallation | null>
  getComfyStatus(): Promise<ComfyStatus>
  onComfyStatusChanged(callback: (status: ComfyStatus) => void): () => void
  openComfyUI(): Promise<void>
  showComfyEditor(top: number | null): Promise<void>
  closeComfyEditor(): Promise<void>
  captureComfyWorkflow(): Promise<SavedWorkflow>
  onComfyEditorState(callback: (error: string | null) => void): () => void
  unloadComfyModels(): Promise<'requested' | 'not-running'>
  getComfySetup(): Promise<ComfySetupState>
  chooseComfySetup(): Promise<ComfySetupState | null>
  installComfySetup(planId: string): Promise<ComfySetupState>
  cancelComfySetup(): Promise<ComfySetupState>
  openComfySetupSource(index: number): Promise<void>
  onComfySetupChanged(callback: (state: ComfySetupState) => void): () => void
  startGeneration(token: string, request: GenerationRequest): Promise<GenerationJob>
  chooseCodexExecutable(): Promise<string | null>
  listGenerations(token: string): Promise<GenerationJob[]>
  cancelGeneration(token: string, jobId: string): Promise<void>
  readGenerationOutput(token: string, jobId: string, outputId: string): Promise<ImageFile>
  acknowledgeGeneration(token: string, jobId: string): Promise<void>
  chooseGenerationWorkflow(): Promise<WorkflowImport | null>
  listGenerationWorkflows(): Promise<{ entries: WorkflowSummary[]; warning?: string }>
  loadGenerationWorkflow(id: string): Promise<SavedWorkflow>
  saveGenerationWorkflow(name: string, workflow: SavedWorkflow, id?: string): Promise<WorkflowSummary>
  inspectGenerationWorkflow(graph: ComfyWorkflow, name: string): Promise<WorkflowImport>
  onGenerationChanged(callback: () => void): () => void
  restoreProject(): Promise<ProjectDocument | null>
  createProject(snapshot: BoardSnapshot, sourceToken?: string | null): Promise<ProjectDocument | null>
  openProject(): Promise<ProjectDocument | null>
  pollBoardFeed(token: string, stamp: string): Promise<import('./boardFeed').FeedResult>
  switchBoard(token: string, id: string, knownAssets?: Record<string, string>): Promise<ProjectDocument>
  editProject(token: string, change: ProjectChange): Promise<ProjectDocument>
  saveProject(token: string, snapshot: BoardSnapshot): Promise<void>
  confirmUnsaved(reason: 'draft' | 'save-failed'): Promise<'save' | 'discard' | 'keep'>
  onCloseRequested(callback: () => void): () => void
  finishClose(close: boolean): Promise<void>
}

declare global {
  interface Window {
    desktop: DesktopApi
  }
}
